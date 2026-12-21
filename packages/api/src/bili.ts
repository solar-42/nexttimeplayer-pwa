import {
  BVID_RE,
  biliResolveResponseSchema,
  biliSubtitleBodySchema,
  biliSubtitleTrackSchema,
  type BiliResolveResponse,
} from "@nexttimeplayer/shared";
import type { Hono } from "hono";
import { audioPlaylist, HLS_INDEX_BYTES, HLS_INDEX_MAX_BYTES } from "./biliHls";
import type { ApiEnv, AppBindings } from "./env";

export interface EdgeCacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface BiliDeps {
  fetchUpstream?: typeof fetch;
  audioTtfbMs?: number;
  audioChunkMs?: number;
  /** 镜像竞速间隔：首选候选超过此时长无结果即并行发起下一个（测试可缩短） */
  audioHedgeMs?: number;
  /** HLS 分片边缘缓存；未注入时用 caches.default，传 null 显式禁用 */
  edgeCache?: EdgeCacheLike | null;
}

const VIEW_URL = "https://api.bilibili.com/x/web-interface/view";
const RELAY_TIMEOUT_MS = 10_000;
const AUDIO_TTFB_MS = 5_000;
const AUDIO_CHUNK_MS = 30_000;
const AUDIO_HEDGE_MS = 800;
const HLS_PART_CACHE_CONTROL = "public, max-age=86400, immutable";
const PLAYLIST_TTL_MS = 5 * 60 * 1000;
const PLAYLIST_CACHE_LIMIT = 16;
const AUDIO_CHUNK_MAX_BYTES = 8 * 1024 * 1024;
const CHUNK_RANGE_RE = /^bytes=(\d{1,10})-(\d{1,10})$/;
const CHUNK_CONTENT_RANGE_RE = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i;
const AUDIO_HOST_COOLDOWN_MS = 5 * 60 * 1000;
const RELAY_FINAL_URL_HEADER = "x-relay-final-url";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const UPSTREAM_HEADERS = { "User-Agent": UA, Referer: "https://www.bilibili.com/" };
const RESOLVE_TTL_MS = 10 * 60 * 1000;
const PLAYURL_URL = "https://api.bilibili.com/x/player/playurl";
const WBI_V2_URL = "https://api.bilibili.com/x/player/wbi/v2";
const CID_RE = /^\d+$/;
const URL_TTL_CAP_MS = 10 * 60 * 1000;
const URL_TTL_MARGIN_MS = 2 * 60 * 1000;
const QUALITY_PRIORITY: Record<"high" | "low", number[]> = {
  high: [30280, 30232, 30216],
  low: [30232, 30216],
};
const PASSTHROUGH_HEADERS = ["content-range", "accept-ranges", "content-length", "content-type"];
const COVER_MAX_BYTES = 8 * 1024 * 1024;
const COVER_CACHE_CONTROL = "public, max-age=604800";

const jsonError = (status: number, code: string) => Response.json({ error: code }, { status });

interface ViewJson {
  code?: number;
  data?: {
    bvid?: string;
    title?: string;
    desc?: string;
    pic?: string;
    duration?: number;
    pages?: Array<{ cid?: number | string; page?: number; part?: string; duration?: number }>;
  };
}

interface PlayurlJson {
  code?: number;
  data?: {
    dash?: { audio?: Array<{ id?: number; baseUrl?: string; backupUrl?: string[] }> };
    durl?: Array<{ url?: string }>;
  };
}

interface WbiV2Json {
  code?: number;
  data?: {
    subtitle?: {
      subtitles?: Array<{ lan?: string; lan_doc?: string; subtitle_url?: string }> | null;
    } | null;
  };
}

const bvidInText = (text: string): string | null => text.match(/BV[0-9A-Za-z]{10}/)?.[0] ?? null;

// view 返回的封面常为 http:// 或协议相对地址，统一升到 https；非法地址视为无封面
function normalizePic(raw: string | undefined): string {
  if (raw === undefined || raw === "") return "";
  const candidate = raw.startsWith("//") ? `https:${raw}` : raw;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    parsed.protocol = "https:";
    return parsed.toString();
  } catch {
    return "";
  }
}

// B站 风控封禁 Cloudflare 出口（HTTP 412 / code -412），元数据请求经家用中转转发
function relayFetchFor(base: string, key: string, direct: typeof fetch): typeof fetch {
  const root = base.replace(/\/+$/, "");
  return (async (input, init) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    headers.set("x-relay-key", key);
    return direct(`${root}/__fetch?url=${encodeURIComponent(href)}`, {
      ...init,
      headers,
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
    });
  }) as typeof fetch;
}

export function mountBiliRoutes(app: Hono<AppBindings>, deps: BiliDeps = {}): void {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const resolveCache = new Map<string, { expiresAt: number; value: BiliResolveResponse }>();
  const relayFetchers = new Map<string, typeof fetch>();

  // apiFor 仅用于 api.bilibili.com / b23.tv / hdslb 等元数据与字幕；音频 CDN（bilivideo）始终直连
  const apiFor = (env: ApiEnv | undefined): typeof fetch => {
    const base = env?.BILI_RELAY_BASE?.trim() ?? "";
    if (base === "") return fetchUpstream;
    const key = env?.BILI_RELAY_KEY ?? "";
    const cacheKey = `${base}\n${key}`;
    let api = relayFetchers.get(cacheKey);
    if (api === undefined) {
      api = relayFetchFor(base, key, fetchUpstream);
      relayFetchers.set(cacheKey, api);
    }
    return api;
  };

  const audioCache = new Map<string, { urls: string[]; expiresAt: number; representation: string }>();
  // 只复用同一次 playurl 解析生成的清单，签名过期或重新解析后 urls 引用会变化。
  const playlists = new Map<string, { urls: string[]; expiresAt: number; text: string }>();
  const playlistResponse = (text: string): Response => new Response(text, {
    headers: { "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "no-store" },
  });
  // B站 CDN 个别镜面对 CF 出口处于黑洞状态（首字节无限挂起），冷却期内排到候选末尾
  const badHosts = new Map<string, number>();

  type AudioTarget = { kind: "ok"; urls: string[]; expiresAt: number; representation: string } | { kind: "unsupported" } | { kind: "error" };

  function hostOf(url: string): string {
    try {
      return new URL(url).hostname;
    } catch {
      return "";
    }
  }

  function orderCandidates(urls: string[]): string[] {
    const now = Date.now();
    const healthy = urls.filter((u) => (badHosts.get(hostOf(u)) ?? 0) <= now);
    const cooling = urls.filter((u) => (badHosts.get(hostOf(u)) ?? 0) > now);
    return [...healthy, ...cooling];
  }

  function expiryOf(url: string): number {
    const capped = Date.now() + URL_TTL_CAP_MS;
    try {
      const deadline = Number(new URL(url).searchParams.get("deadline"));
      if (Number.isFinite(deadline) && deadline > 0) {
        return Math.min(capped, deadline * 1000) - URL_TTL_MARGIN_MS;
      }
    } catch {
      // 非法 URL 走封顶 TTL
    }
    return capped - URL_TTL_MARGIN_MS;
  }

  async function resolveAudio(bvid: string, cid: string, q: "high" | "low", api: typeof fetch): Promise<AudioTarget> {
    const key = `${bvid}:${cid}:${q}`;
    const cached = audioCache.get(key);
    if (cached && cached.expiresAt > Date.now()) return { kind: "ok", ...cached };
    audioCache.delete(key);
    let json: PlayurlJson;
    try {
      const res = await api(`${PLAYURL_URL}?bvid=${bvid}&cid=${cid}&fnval=4048&fourk=0`, {
        headers: UPSTREAM_HEADERS,
      });
      if (!res.ok) return { kind: "error" };
      json = (await res.json()) as PlayurlJson;
    } catch {
      return { kind: "error" };
    }
    if (json.code !== 0 || !json.data) return { kind: "error" };
    const audio = json.data.dash?.audio ?? [];
    const urls: string[] = [];
    const seen = new Set<string>();
    const push = (candidate: string | undefined): void => {
      if (candidate !== undefined && candidate !== "" && !seen.has(candidate)) {
        seen.add(candidate);
        urls.push(candidate);
      }
    };
    let representation = "progressive";
    // 锁定一种音质表示，只允许在该表示的 CDN 镜像间轮换。
    for (const id of QUALITY_PRIORITY[q]) {
      const hit = audio.find((a) => a.id === id);
      if (hit === undefined) continue;
      push(hit.baseUrl);
      for (const backup of hit.backupUrl ?? []) push(backup);
      if (urls.length === 0) continue;
      representation = `dash-${id}`;
      break;
    }
    if (urls.length === 0) {
      const fallback = json.data.durl?.[0]?.url ?? null;
      if (fallback === null) return { kind: "unsupported" };
      let pathname: string;
      try {
        pathname = new URL(fallback).pathname.toLowerCase();
      } catch {
        return { kind: "unsupported" };
      }
      if (!pathname.endsWith(".mp4")) return { kind: "unsupported" };
      push(fallback);
    }
    const firstUrl = urls[0];
    if (firstUrl === undefined) return { kind: "unsupported" };
    const target = { urls, expiresAt: expiryOf(firstUrl), representation };
    if (target.expiresAt > Date.now()) audioCache.set(key, target);
    return { kind: "ok", ...target };
  }

  // 超时仅约束首字节：拿到响应头即清定时器，音频流本体不受 5s 限制。
  // signal 为竞速取消信号：输家在拿到响应头前被取消时 fetch 直接拒绝。
  async function fetchAudio(
    url: string, range: string | null, ttfbMs: number, signal?: AbortSignal,
  ): Promise<Response | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ttfbMs);
    const onAbort = (): void => controller.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const headers: Record<string, string> = { ...UPSTREAM_HEADERS };
      if (range !== null) headers.Range = range;
      return await fetchUpstream(url, { headers, signal: controller.signal });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  }

  type PickResult = { kind: "ok"; response: Response } | { kind: "stale" } | { kind: "failed" };

  // 镜像竞速：首选候选超过 hedgeMs 无结果就并行发起下一个，先成功者胜并取消其余。
  // 整块缓冲校验不变（不做流式转发）；失败候选照旧进冷却，任一 stale 仍按 stale 汇报，
  // 被竞速取消的输家不记冷却。parentSignal 中止（客户端断开）时全部取消并按 failed 返回。
  async function raceCandidates<T>(
    urls: string[],
    parentSignal: AbortSignal | undefined,
    attempt: (url: string, signal: AbortSignal) => Promise<{ kind: "ok"; value: T } | { kind: "stale" } | { kind: "failed" }>,
    dispose: (value: T) => void,
  ): Promise<{ kind: "ok"; value: T } | { kind: "stale" } | { kind: "failed" }> {
    const hedgeMs = deps.audioHedgeMs ?? AUDIO_HEDGE_MS;
    const seenHosts = new Set<string>();
    const candidates = orderCandidates(urls).filter((url) => {
      const host = hostOf(url);
      if (seenHosts.has(host)) return false;
      seenHosts.add(host);
      return true;
    });
    if (candidates.length === 0 || parentSignal?.aborted) return { kind: "failed" };

    return await new Promise((resolve) => {
      let nextIndex = 0;
      let inFlight = 0;
      let stale = false;
      let settled = false;
      let hedgeTimer: ReturnType<typeof setTimeout> | null = null;
      const controllers = new Set<AbortController>();

      const finish = (result: { kind: "ok"; value: T } | { kind: "stale" } | { kind: "failed" }): void => {
        if (settled) {
          if (result.kind === "ok") dispose(result.value);
          return;
        }
        settled = true;
        if (hedgeTimer !== null) clearTimeout(hedgeTimer);
        parentSignal?.removeEventListener("abort", onParentAbort);
        for (const controller of controllers) controller.abort();
        resolve(result);
      };
      const onParentAbort = (): void => finish({ kind: "failed" });
      parentSignal?.addEventListener("abort", onParentAbort, { once: true });

      const maybeFinishExhausted = (): void => {
        if (!settled && nextIndex >= candidates.length && inFlight === 0) {
          finish(stale ? { kind: "stale" } : { kind: "failed" });
        }
      };
      const armHedge = (): void => {
        if (hedgeTimer !== null) clearTimeout(hedgeTimer);
        hedgeTimer = null;
        if (settled || nextIndex >= candidates.length) return;
        hedgeTimer = setTimeout(() => {
          hedgeTimer = null;
          launch();
        }, hedgeMs);
      };
      const launch = (): void => {
        if (settled || nextIndex >= candidates.length) return;
        const url = candidates[nextIndex] as string;
        nextIndex += 1;
        const host = hostOf(url);
        const controller = new AbortController();
        controllers.add(controller);
        inFlight += 1;
        armHedge();
        void attempt(url, controller.signal).then(
          (result) => {
            controllers.delete(controller);
            inFlight -= 1;
            if (settled) {
              if (result.kind === "ok") dispose(result.value);
              return;
            }
            if (result.kind === "ok") {
              badHosts.delete(host);
              finish(result);
              return;
            }
            if (controller.signal.aborted) {
              // 仅 parentSignal 中止会走到这里（finish 已结算时上面已返回）
              maybeFinishExhausted();
              return;
            }
            if (result.kind === "stale") stale = true;
            else badHosts.set(host, Date.now() + AUDIO_HOST_COOLDOWN_MS);
            // 当前候选已明确失败：不等竞速间隔，立即补发下一个
            if (nextIndex < candidates.length) launch();
            else maybeFinishExhausted();
          },
          () => {
            controllers.delete(controller);
            inFlight -= 1;
            if (settled) return;
            if (!controller.signal.aborted) badHosts.set(host, Date.now() + AUDIO_HOST_COOLDOWN_MS);
            if (nextIndex < candidates.length) launch();
            else maybeFinishExhausted();
          },
        );
      };
      launch();
    });
  }

  async function pickAudio(urls: string[], range: string | null, ttfbMs: number): Promise<PickResult> {
    const result = await raceCandidates<Response>(
      urls,
      undefined,
      async (url, signal) => {
        const response = await fetchAudio(url, range, ttfbMs, signal);
        if (response !== null && (response.status === 200 || response.status === 206)) {
          return { kind: "ok", value: response };
        }
        if (response !== null) {
          const stale = response.status === 403 || response.status === 410;
          await response.body?.cancel().catch(() => undefined);
          return stale ? { kind: "stale" } : { kind: "failed" };
        }
        return { kind: "failed" };
      },
      (response) => void response.body?.cancel().catch(() => undefined),
    );
    return result.kind === "ok" ? { kind: "ok", response: result.value } : result;
  }

  type ChunkPayload = {
    kind: "ok";
    bytes: Uint8Array<ArrayBuffer>;
    total: number;
    contentType: string;
  };
  type ChunkFetchResult = ChunkPayload | { kind: "stale" } | { kind: "failed" };
  type ChunkPickResult = { kind: "ok"; payload: ChunkPayload } | { kind: "stale" } | { kind: "failed" };

  // 缓存下载分块：整块读完再返回，超时/短包/慢速镜像立即换候选重试，
  // 避免单条长连接占住整段下载、坏镜像拖死全局进度
  async function fetchAudioChunk(
    url: string, start: number, end: number, timeoutMs: number, signal: AbortSignal,
  ): Promise<ChunkFetchResult> {
    const controller = new AbortController();
    const onAbort = (): void => controller.abort();
    const timer = setTimeout(onAbort, timeoutMs);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      const res = await fetchUpstream(url, {
        headers: { ...UPSTREAM_HEADERS, Range: `bytes=${start}-${end}` },
        signal: controller.signal,
      });
      if (res.status === 403 || res.status === 410) {
        await res.body?.cancel().catch(() => undefined);
        return { kind: "stale" };
      }
      if (res.status !== 206) {
        await res.body?.cancel().catch(() => undefined);
        return { kind: "failed" };
      }
      const header = res.headers.get("content-range");
      const parsed = header === null ? null : CHUNK_CONTENT_RANGE_RE.exec(header);
      if (parsed === null || parsed[3] === "*") {
        await res.body?.cancel().catch(() => undefined);
        return { kind: "failed" };
      }
      const rangeStart = Number(parsed[1]);
      const rangeEnd = Number(parsed[2]);
      const total = Number(parsed[3]);
      const declaredLength = res.headers.get("content-length");
      const span = rangeEnd - rangeStart + 1;
      const contentType = res.headers.get("content-type");
      if (
        !Number.isSafeInteger(total) || total <= 0 || rangeStart !== start || rangeEnd < start ||
        rangeEnd >= total || rangeEnd > end || (rangeEnd < end && rangeEnd !== total - 1) ||
        (declaredLength !== null && Number(declaredLength) !== span) || !contentType
      ) {
        await res.body?.cancel().catch(() => undefined);
        return { kind: "failed" };
      }
      const reader = res.body?.getReader();
      if (!reader) return { kind: "failed" };
      const bytes = new Uint8Array(span);
      let received = 0;
      let completed = false;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            completed = true;
            break;
          }
          if (received + value.byteLength > span) return { kind: "failed" };
          bytes.set(value, received);
          received += value.byteLength;
        }
      } finally {
        if (!completed) void reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      if (received !== span) return { kind: "failed" };
      return { kind: "ok", bytes, total, contentType };
    } catch {
      return { kind: "failed" };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
  }

  async function pickAudioChunk(
    urls: string[], start: number, end: number, timeoutMs: number, signal: AbortSignal,
  ): Promise<ChunkPickResult> {
    const result = await raceCandidates<ChunkPayload>(
      urls,
      signal,
      async (url, attemptSignal) => {
        const chunk = await fetchAudioChunk(url, start, end, timeoutMs, attemptSignal);
        return chunk.kind === "ok" ? { kind: "ok", value: chunk } : chunk;
      },
      () => undefined,
    );
    return result.kind === "ok" ? { kind: "ok", payload: result.value } : result;
  }

  async function resolveBvidFromUrl(raw: string, api: typeof fetch): Promise<string | null> {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return bvidInText(raw);
    }
    const direct = bvidInText(parsed.pathname + parsed.search);
    if (direct !== null) return direct;
    if (parsed.hostname === "b23.tv" || parsed.hostname.endsWith(".b23.tv")) {
      try {
        const landed = await api(parsed.toString(), { redirect: "follow", headers: UPSTREAM_HEADERS });
        // 经中转时重定向在 relay 侧完成，最终 URL 由响应头带回
        const finalUrl = landed.headers.get(RELAY_FINAL_URL_HEADER) ?? landed.url ?? "";
        return bvidInText(finalUrl);
      } catch {
        return null;
      }
    }
    return null;
  }

  async function fetchResolve(bvid: string, api: typeof fetch): Promise<BiliResolveResponse | null> {
    const cached = resolveCache.get(bvid);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    let json: ViewJson;
    try {
      const res = await api(`${VIEW_URL}?bvid=${bvid}`, { headers: UPSTREAM_HEADERS });
      if (!res.ok) return null;
      json = (await res.json()) as ViewJson;
    } catch {
      return null;
    }
    if (json.code !== 0 || !json.data) return null;
    const data = json.data;
    const parsed = biliResolveResponseSchema.safeParse({
      bvid: data.bvid ?? bvid,
      title: data.title ?? "",
      desc: data.desc ?? "",
      pic: normalizePic(data.pic),
      duration: data.duration ?? 0,
      pages: (data.pages ?? []).map((p, index) => ({
        cid: String(p.cid ?? ""),
        page: p.page ?? index + 1,
        part: p.part ?? "",
        duration: p.duration ?? 0,
      })),
    });
    if (!parsed.success) return null;
    resolveCache.set(bvid, { expiresAt: Date.now() + RESOLVE_TTL_MS, value: parsed.data });
    return parsed.data;
  }

  // HLS 分片边缘缓存：键只含曲目标识与字节范围，不含签名上游 URL；
  // 本地/测试无 caches.default 时安全降级为不缓存。
  function edgeCache(): EdgeCacheLike | null {
    if (deps.edgeCache !== undefined) return deps.edgeCache;
    try {
      if (typeof caches === "undefined") return null;
      return (caches as CacheStorage & { default?: Cache }).default ?? null;
    } catch {
      return null;
    }
  }

  function waitUntilFor(c: { executionCtx?: { waitUntil?: (p: Promise<unknown>) => void } }): (p: Promise<unknown>) => void {
    return (promise) => {
      try {
        c.executionCtx?.waitUntil?.(promise);
      } catch {
        void promise.catch(() => undefined);
      }
    };
  }

  app.get("/api/bili/resolve", async (c) => {
    const api = apiFor(c.env);
    const bvidParam = c.req.query("bvid");
    const urlParam = c.req.query("url");
    let bvid: string | null;
    if (bvidParam !== undefined) {
      if (!BVID_RE.test(bvidParam)) return jsonError(400, "invalid_bvid");
      bvid = bvidParam;
    } else if (urlParam !== undefined) {
      bvid = await resolveBvidFromUrl(urlParam, api);
      if (bvid === null) return jsonError(400, "invalid_url");
    } else {
      return jsonError(400, "missing_param");
    }
    const resolved = await fetchResolve(bvid, api);
    if (resolved === null) return jsonError(502, "upstream_unavailable");
    return Response.json(resolved);
  });

  app.get("/api/bili/stream", async (c) => {
    const api = apiFor(c.env);
    const bvid = c.req.query("bvid") ?? "";
    const cid = c.req.query("cid") ?? "";
    const q = c.req.query("q");
    if (!BVID_RE.test(bvid)) return jsonError(400, "invalid_bvid");
    if (!CID_RE.test(cid)) return jsonError(400, "invalid_cid");
    if (q !== "high" && q !== "low") return jsonError(400, "invalid_q");
    const rangeHeader = c.req.header("range") ?? null;
    const hls = c.req.query("hls");
    const chunkMode = c.req.query("chunk") === "1";
    if (hls !== undefined && (chunkMode || (hls !== "1" && hls !== "part"))) return jsonError(400, "invalid_hls");
    const expectedTotal = c.req.query("total");
    const expectedRepresentation = c.req.query("representation");
    if (hls === "part" && (
      !/^\d{1,10}$/.test(expectedTotal ?? "") || !/^dash-(30280|30232|30216)$/.test(expectedRepresentation ?? "")
    )) return jsonError(400, "invalid_hls_part");
    let chunk: { start: number; end: number } | null = hls === "1" ? { start: 0, end: HLS_INDEX_BYTES - 1 } : null;
    if (chunkMode || hls === "part") {
      const chunkRange = hls === "part" ? `bytes=${c.req.query("part") ?? ""}` : rangeHeader;
      const parsed = chunkRange === null ? null : CHUNK_RANGE_RE.exec(chunkRange);
      if (parsed === null) return jsonError(400, "invalid_range");
      const start = Number(parsed[1]);
      const end = Number(parsed[2]);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return jsonError(400, "invalid_range");
      if (end < start || end - start + 1 > AUDIO_CHUNK_MAX_BYTES ||
        (hls === "part" && end >= Number(expectedTotal))) return jsonError(400, "invalid_range");
      chunk = { start, end };
    }
    const range = chunkMode || c.req.query("full") === "1" ? null : rangeHeader;
    const ttfbMs = deps.audioTtfbMs ?? AUDIO_TTFB_MS;
    const chunkMs = deps.audioChunkMs ?? AUDIO_CHUNK_MS;

    // 分片内容由 bvid+cid+q+范围+representation+total 唯一确定且不可变，
    // 命中边缘缓存可跳过 playurl 解析与回源；写入时已做整块校验，错误响应不入缓存。
    const partCache = hls === "part" ? edgeCache() : null;
    const partCacheKey = hls === "part" && chunk !== null
      ? new Request(
        `https://ntp-hls-part.internal/${bvid}/${cid}/${q}/${chunk.start}-${chunk.end}` +
        `/${expectedRepresentation}/${expectedTotal}`,
      )
      : null;
    if (partCache !== null && partCacheKey !== null && chunk !== null) {
      const hit = await partCache.match(partCacheKey).catch(() => undefined);
      if (hit !== undefined && hit.status === 200 &&
        Number(hit.headers.get("content-length")) === chunk.end - chunk.start + 1) {
        return new Response(hit.body, hit);
      }
    }

    const first = await resolveAudio(bvid, cid, q, api);
    if (first.kind === "unsupported") return jsonError(415, "flv_unsupported");
    if (first.kind === "error") return jsonError(502, "upstream_unavailable");

    if (chunk !== null) {
      const { start, end } = chunk;
      let representation = first.representation;
      if (hls === "1" && !representation.startsWith("dash-")) return jsonError(415, "hls_unsupported");
      if (hls === "part" && representation !== expectedRepresentation) return jsonError(502, "audio_changed");
      const signal = c.req.raw.signal;
      let currentUrls = first.urls;
      const playlistKey = `${bvid}:${cid}:${q}`;
      if (hls === "1") {
        const hit = playlists.get(playlistKey);
        if (hit && hit.urls === currentUrls && hit.expiresAt > Date.now()) return playlistResponse(hit.text);
      }
      let pickedChunk = await pickAudioChunk(currentUrls, start, end, chunkMs, signal);
      if (pickedChunk.kind === "stale") {
        audioCache.delete(`${bvid}:${cid}:${q}`);
        const second = await resolveAudio(bvid, cid, q, api);
        if (second.kind !== "ok") return jsonError(502, "upstream_unavailable");
        representation = second.representation;
        if (hls === "1" && !representation.startsWith("dash-")) return jsonError(415, "hls_unsupported");
        if (hls === "part" && representation !== expectedRepresentation) return jsonError(502, "audio_changed");
        currentUrls = second.urls;
        pickedChunk = await pickAudioChunk(currentUrls, start, end, chunkMs, signal);
      }
      if (pickedChunk.kind !== "ok") return jsonError(502, "upstream_unavailable");
      let payload = pickedChunk.payload;
      if (hls === "1") {
        const partUrl = (partStart: number, partEnd: number): string => {
          const params = new URLSearchParams({
            bvid, cid, q, hls: "part", part: `${partStart}-${partEnd}`,
            representation, total: String(payload.total),
          });
          return `/api/bili/stream?${params}`;
        };
        let playlist = audioPlaylist(payload.bytes, payload.total, AUDIO_CHUNK_MAX_BYTES, partUrl);
        if (playlist === null && payload.total > payload.bytes.byteLength &&
          payload.bytes.byteLength < HLS_INDEX_MAX_BYTES) {
          // 64KB 小探测没覆盖完整 sidx（moov 较大时）：补拉到 256KB 再解析一次
          const retryEnd = Math.min(HLS_INDEX_MAX_BYTES, payload.total) - 1;
          const retry = await pickAudioChunk(currentUrls, 0, retryEnd, chunkMs, signal);
          if (retry.kind === "ok" && retry.payload.total === payload.total) {
            payload = retry.payload;
            playlist = audioPlaylist(payload.bytes, payload.total, AUDIO_CHUNK_MAX_BYTES, partUrl);
          }
        }
        if (playlist === null) return jsonError(415, "hls_unsupported");
        playlists.delete(playlistKey);
        if (playlists.size >= PLAYLIST_CACHE_LIMIT) {
          const oldest = playlists.keys().next().value;
          if (oldest !== undefined) playlists.delete(oldest);
        }
        playlists.set(playlistKey, { urls: currentUrls, expiresAt: Date.now() + PLAYLIST_TTL_MS, text: playlist });
        return playlistResponse(playlist);
      }
      if (hls === "part") {
        if (payload.total !== Number(expectedTotal) || payload.bytes.byteLength !== end - start + 1) {
          return jsonError(502, "audio_changed");
        }
        const partHeaders = {
          "Content-Type": "audio/mp4", "Cache-Control": HLS_PART_CACHE_CONTROL,
          "Content-Length": String(payload.bytes.byteLength),
        };
        if (partCache !== null && partCacheKey !== null) {
          waitUntilFor(c)(partCache.put(partCacheKey, new Response(payload.bytes, { headers: partHeaders })));
        }
        return new Response(payload.bytes, { headers: partHeaders });
      }
      const headers = new Headers();
      headers.set("Cache-Control", "no-store");
      headers.set("Accept-Ranges", "bytes");
      headers.set("Content-Length", String(payload.bytes.byteLength));
      headers.set("Content-Type", payload.contentType);
      headers.set("X-Audio-Representation", representation);
      const actualEnd = start + payload.bytes.byteLength - 1;
      headers.set("Content-Range", `bytes ${start}-${actualEnd}/${payload.total}`);
      return new Response(payload.bytes, { status: 206, headers });
    }

    let picked = await pickAudio(first.urls, range, ttfbMs);
    if (picked.kind === "stale") {
      audioCache.delete(`${bvid}:${cid}:${q}`);
      const second = await resolveAudio(bvid, cid, q, api);
      if (second.kind !== "ok") return jsonError(502, "upstream_unavailable");
      picked = await pickAudio(second.urls, range, ttfbMs);
    }
    if (picked.kind !== "ok") return jsonError(502, "upstream_unavailable");
    const upstream = picked.response;
    const headers = new Headers();
    for (const name of PASSTHROUGH_HEADERS) {
      const value = upstream.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    headers.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers });
  });

  app.get("/api/bili/subtitles", async (c) => {
    const api = apiFor(c.env);
    const bvid = c.req.query("bvid") ?? "";
    const cid = c.req.query("cid") ?? "";
    if (!BVID_RE.test(bvid)) return jsonError(400, "invalid_bvid");
    if (!CID_RE.test(cid)) return jsonError(400, "invalid_cid");
    const cookie = c.req.header("x-bili-cookie") ?? null;
    const headers: Record<string, string> = { ...UPSTREAM_HEADERS };
    if (cookie !== null && cookie !== "") headers.Cookie = cookie;
    let json: WbiV2Json;
    try {
      const res = await api(`${WBI_V2_URL}?bvid=${bvid}&cid=${cid}`, { headers });
      if (!res.ok) return jsonError(502, "upstream_unavailable");
      json = (await res.json()) as WbiV2Json;
    } catch {
      return jsonError(502, "upstream_unavailable");
    }
    // -101 = 未登录：游客常态，返回空轨列表交由客户端降级提示
    if (json.code === -101) {
      return Response.json({ subtitles: [] }, { headers: { "Cache-Control": "no-store" } });
    }
    if (json.code !== 0) return jsonError(502, "upstream_unavailable");
    const subtitles: Array<{ lan: string; lanDoc: string; url: string }> = [];
    for (const item of json.data?.subtitle?.subtitles ?? []) {
      const raw = item.subtitle_url ?? "";
      const url = raw.startsWith("//") ? `https:${raw}` : raw;
      const parsed = biliSubtitleTrackSchema.safeParse({
        lan: item.lan ?? "",
        lanDoc: item.lan_doc ?? "",
        url,
      });
      if (parsed.success) subtitles.push(parsed.data);
    }
    return Response.json({ subtitles }, { headers: { "Cache-Control": "no-store" } });
  });

  function isAllowedHdslbHost(host: string): boolean {
    return host === "hdslb.com" || host.endsWith(".hdslb.com");
  }

  app.get("/api/bili/subtitle", async (c) => {
    const src = c.req.query("src");
    if (src === undefined || src === "") return jsonError(400, "missing_param");
    let target: URL;
    try {
      target = new URL(src);
    } catch {
      return jsonError(400, "invalid_src");
    }
    if ((target.protocol !== "https:" && target.protocol !== "http:") || !isAllowedHdslbHost(target.hostname)) {
      return jsonError(400, "invalid_src");
    }
    // 字幕 CDN 不需要也不得携带用户 Cookie
    let json: unknown;
    try {
      const res = await apiFor(c.env)(target.toString(), { headers: UPSTREAM_HEADERS });
      if (!res.ok) return jsonError(502, "upstream_unavailable");
      json = await res.json();
    } catch {
      return jsonError(502, "upstream_unavailable");
    }
    const parsed = biliSubtitleBodySchema.safeParse(json);
    if (!parsed.success) return jsonError(502, "upstream_unavailable");
    return Response.json(parsed.data, { headers: { "Cache-Control": "no-store" } });
  });

  // 封面仅从 B站 图床 *.hdslb.com 取图，不带 Cookie；公开资源允许边缘与浏览器缓存
  app.get("/api/bili/cover", async (c) => {
    const src = c.req.query("src");
    if (src === undefined || src === "") return jsonError(400, "missing_param");
    let target: URL;
    try {
      target = new URL(src);
    } catch {
      return jsonError(400, "invalid_src");
    }
    if ((target.protocol !== "https:" && target.protocol !== "http:") || !isAllowedHdslbHost(target.hostname)) {
      return jsonError(400, "invalid_src");
    }
    target.protocol = "https:";
    const api = apiFor(c.env);
    const attempt = async (url: string): Promise<Response | null> => {
      try {
        const res = await api(url, { headers: UPSTREAM_HEADERS });
        if (!res.ok) return null;
        const type = res.headers.get("content-type") ?? "";
        return type.toLowerCase().startsWith("image/") ? res : null;
      } catch {
        return null;
      }
    };
    // B站 图床支持 @宽_高_裁剪 参数：播放页封面只需 ~672px，取 webp 大幅减小传输与缓存体积
    const renderedPath = target.pathname.includes("@")
      ? null
      : `${target.pathname}@672w_378h_1c.webp`;
    let upstream: Response | null = null;
    if (renderedPath !== null) {
      const rendered = new URL(target.toString());
      rendered.pathname = renderedPath;
      upstream = await attempt(rendered.toString());
    }
    if (upstream === null) upstream = await attempt(target.toString());
    if (upstream === null) return jsonError(502, "upstream_unavailable");
    const contentType = upstream.headers.get("content-type") ?? "";
    const declaredLength = Number(upstream.headers.get("content-length") ?? "");
    if (Number.isFinite(declaredLength) && declaredLength > COVER_MAX_BYTES) {
      return jsonError(502, "upstream_unavailable");
    }
    const headers = new Headers();
    headers.set("Content-Type", contentType);
    const contentLength = upstream.headers.get("content-length");
    if (contentLength !== null) headers.set("Content-Length", contentLength);
    headers.set("Cache-Control", COVER_CACHE_CONTROL);
    return new Response(upstream.body, { status: 200, headers });
  });
}
