import { timeoutSignal } from "../lib/abort";
import { parseRangeHeader } from "./range";

// Safari/WebKit 逐段拉流时每段都付一次中转首字节；把整段缓存到本地后，
// 后续分段请求全部由 Cache Storage 即时应答，不再触发上游请求。
export const FILL_MAX_BYTES = 32 * 1024 * 1024;
export const FILL_RETRY_MS = 60_000;
// 移动网络整段下载可能远超 15s；页面侧预取失败后的兜底等待放宽，避免过早回退到 WebKit 播不了的透传
export const FILL_WAIT_MS = 45_000;
const FILL_TIMEOUT_MS = 90_000;

export interface StreamParams {
  bvid: string;
  cid: string;
  quality: string;
  full: boolean;
}

// Safari/WebKit 的媒体加载器要么逐段请求、要么抱住一个慢响应不放：
// 前者每段都付一次中转首字节，后者在慢链路上永远等不到 canplay。
// 对 WebKit 引擎改用「先整段落盘、再从缓存应答」；Chromium/Firefox 逐段透传可用，不改变其行为。
export function isWebKitLike(userAgent: string): boolean {
  if (/CriOS|FxiOS|EdgiOS/.test(userAgent)) return true;
  if (/(Chrome|Chromium|Edg|OPR|Firefox)\//.test(userAgent)) return false;
  return /AppleWebKit\//.test(userAgent) && /Safari\//.test(userAgent);
}

export function parseStreamParams(url: URL): StreamParams | null {
  const bvid = url.searchParams.get("bvid") ?? "";
  const cid = url.searchParams.get("cid") ?? "";
  if (bvid === "" || cid === "") return null;
  return {
    bvid,
    cid,
    quality: url.searchParams.get("q") ?? "high",
    full: url.searchParams.get("full") === "1",
  };
}

export function offlineKeyFor(bvid: string, cid: string): string {
  return `https://offline.local/audio/${bvid}/${cid}`;
}

export function fillUrlFor(params: StreamParams): string {
  const query = new URLSearchParams({ bvid: params.bvid, cid: params.cid, q: params.quality, full: "1" });
  return `/api/bili/stream?${query.toString()}`;
}

export function serveBlobResponse(request: Request, blob: Blob, sourceHeaders?: HeadersInit): Response {
  const headers = new Headers(sourceHeaders);
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", "no-store");
  const range = parseRangeHeader(request.headers.get("range"), blob.size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${blob.size}` } });
  }
  if (range === null) {
    return new Response(blob, { status: 200, headers });
  }
  headers.set("content-range", `bytes ${range.start}-${range.end}/${blob.size}`);
  headers.set("content-length", String(range.end - range.start + 1));
  return new Response(blob.slice(range.start, range.end + 1), { status: 206, headers });
}

export interface AudioFillDeps {
  fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;
  openCache: () => Promise<Cache>;
  shouldFill?: () => boolean;
  maxBytes?: number;
  retryMs?: number;
  now?: () => number;
}

// 每首曲目只拉一次整段（full=1）写入 audio-v1；cache.put 在响应完整读完前原子不可见，
// 因此下载期间的再请求继续走透传，落盘后自然切到缓存应答。
export class AudioFillController {
  private readonly inflight = new Map<string, Promise<void>>();
  private readonly failedAt = new Map<string, number>();
  private readonly fetchImpl: AudioFillDeps["fetchImpl"];
  private readonly openCache: AudioFillDeps["openCache"];
  private readonly shouldFill: () => boolean;
  private readonly maxBytes: number;
  private readonly retryMs: number;
  private readonly now: () => number;

  constructor(deps: AudioFillDeps) {
    this.fetchImpl = deps.fetchImpl;
    this.openCache = deps.openCache;
    this.shouldFill = deps.shouldFill ?? (() => true);
    this.maxBytes = deps.maxBytes ?? FILL_MAX_BYTES;
    this.retryMs = deps.retryMs ?? FILL_RETRY_MS;
    this.now = deps.now ?? (() => Date.now());
  }

  pending(key: string): Promise<void> | undefined {
    return this.inflight.get(key);
  }

  ensure(key: string, streamUrl: string): void {
    if (this.inflight.has(key)) return;
    if (!this.shouldFill()) return;
    const failedAt = this.failedAt.get(key);
    if (failedAt !== undefined && this.now() - failedAt < this.retryMs) return;
    const task = this.run(key, streamUrl)
      .catch(() => {
        this.failedAt.set(key, this.now());
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, task);
  }

  private async run(key: string, streamUrl: string): Promise<void> {
    const res = await this.fetchImpl(streamUrl, { signal: timeoutSignal(FILL_TIMEOUT_MS) });
    if (!res.ok || res.body === null) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`fill -> HTTP ${res.status}`);
    }
    const length = Number(res.headers.get("content-length"));
    // 长度未知或超限时放弃整段缓存（超长演出回退到逐段透传，避免吃掉几十上百 MB 内存/流量）
    if (!Number.isFinite(length) || length <= 0 || length > this.maxBytes) {
      await res.body.cancel().catch(() => undefined);
      throw new Error("fill skipped: size");
    }
    const cache = await this.openCache();
    await cache.put(key, res);
  }
}
