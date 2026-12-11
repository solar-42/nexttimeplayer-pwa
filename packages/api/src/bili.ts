import {
  BVID_RE,
  biliResolveResponseSchema,
  biliSubtitleBodySchema,
  biliSubtitleTrackSchema,
  type BiliResolveResponse,
} from "@nexttimeplayer/shared";
import type { Hono } from "hono";
import type { ApiEnv, AppBindings } from "./env";

export interface BiliDeps {
  fetchUpstream?: typeof fetch;
}

const VIEW_URL = "https://api.bilibili.com/x/web-interface/view";
const RELAY_TIMEOUT_MS = 10_000;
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

const jsonError = (status: number, code: string) => Response.json({ error: code }, { status });

interface ViewJson {
  code?: number;
  data?: {
    bvid?: string;
    title?: string;
    desc?: string;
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

  const audioCache = new Map<string, { url: string; expiresAt: number }>();

  type AudioTarget = { kind: "ok"; url: string; expiresAt: number } | { kind: "unsupported" } | { kind: "error" };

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
    let url: string | null = null;
    for (const id of QUALITY_PRIORITY[q]) {
      const hit = audio.find((a) => a.id === id);
      const candidate = hit?.baseUrl ?? hit?.backupUrl?.[0] ?? null;
      if (candidate !== null) {
        url = candidate;
        break;
      }
    }
    if (url === null) {
      const fallback = json.data.durl?.[0]?.url ?? null;
      if (fallback === null) return { kind: "unsupported" };
      let pathname: string;
      try {
        pathname = new URL(fallback).pathname.toLowerCase();
      } catch {
        return { kind: "unsupported" };
      }
      if (!pathname.endsWith(".mp4")) return { kind: "unsupported" };
      url = fallback;
    }
    const target = { url, expiresAt: expiryOf(url) };
    if (target.expiresAt > Date.now()) audioCache.set(key, target);
    return { kind: "ok", ...target };
  }

  async function fetchAudio(url: string, range: string | null): Promise<Response | null> {
    try {
      const headers: Record<string, string> = { ...UPSTREAM_HEADERS };
      if (range !== null) headers.Range = range;
      return await fetchUpstream(url, { headers });
    } catch {
      return null;
    }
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
    const range = c.req.query("full") === "1" ? null : (c.req.header("range") ?? null);

    const first = await resolveAudio(bvid, cid, q, api);
    if (first.kind === "unsupported") return jsonError(415, "flv_unsupported");
    if (first.kind === "error") return jsonError(502, "upstream_unavailable");
    let upstream = await fetchAudio(first.url, range);
    if (upstream !== null && (upstream.status === 403 || upstream.status === 410)) {
      audioCache.delete(`${bvid}:${cid}:${q}`);
      const second = await resolveAudio(bvid, cid, q, api);
      if (second.kind !== "ok") return jsonError(502, "upstream_unavailable");
      upstream = await fetchAudio(second.url, range);
    }
    if (upstream === null || (upstream.status !== 200 && upstream.status !== 206)) {
      return jsonError(502, "upstream_unavailable");
    }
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

  function isAllowedSubtitleHost(host: string): boolean {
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
    if ((target.protocol !== "https:" && target.protocol !== "http:") || !isAllowedSubtitleHost(target.hostname)) {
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
}
