export const AUDIO_CHUNK_BYTES = 2 * 1024 * 1024;
export const AUDIO_CHUNK_TIMEOUT_MS = 30_000;
export const AUDIO_CHUNK_ATTEMPTS = 3;
const RETRY_BASE_MS = 200;

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface AudioChunkSource {
  bvid: string;
  cid: string;
  quality?: string;
}

export interface FetchAudioOptions {
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  onProgress?: (receivedBytes: number, totalBytes: number | null) => void;
  chunkBytes?: number;
  chunkTimeoutMs?: number;
  attempts?: number;
  retryDelayMs?: number;
  maxBytes?: number;
}

export interface FetchedAudio {
  blob: Blob;
  bytes: number;
  type: string;
  totalBytes: number | null;
}

export function chunkStreamUrl(source: AudioChunkSource): string {
  const query = new URLSearchParams({
    bvid: source.bvid,
    cid: source.cid,
    q: source.quality === "low" ? "low" : "high",
    chunk: "1",
  });
  return `/api/bili/stream?${query.toString()}`;
}

function abortError(): Error {
  return new DOMException("The operation was aborted.", "AbortError");
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw abortError();
}

function delay(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    throwIfAborted(signal);
    const onAbort = (): void => {
      cleanup();
      reject(abortError());
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

interface ChunkData {
  status: 200 | 206;
  bytes: Uint8Array;
  end: number;
  total: number | null;
  type: string | null;
}

function parseContentRange(value: string | null): { start: number; end: number; total: number | null } | null {
  if (value === null) return null;
  const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/i.exec(value.trim());
  if (match === null) return null;
  return {
    start: Number(match[1]),
    end: Number(match[2]),
    total: match[3] === "*" ? null : Number(match[3]),
  };
}

// 单块超时约束整块读入（含 body），慢镜像在超时前拿不到完整块就交给上层重试换镜像
async function readChunk(
  fetchImpl: FetchLike,
  url: string,
  offset: number,
  end: number,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<ChunkData> {
  throwIfAborted(signal);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = (): void => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetchImpl(url, { headers: { Range: `bytes=${offset}-${end}` }, signal: controller.signal });
    if (res.status === 200) {
      if (offset !== 0) {
        await res.body?.cancel().catch(() => undefined);
        throw new Error("unexpected_full_body");
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength === 0) throw new Error("empty_audio_body");
      return { status: 200, bytes, end: bytes.byteLength - 1, total: bytes.byteLength, type: res.headers.get("content-type") };
    }
    if (res.status !== 206) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${res.status}`);
    }
    const range = parseContentRange(res.headers.get("content-range"));
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength === 0) throw new Error("empty_audio_body");
    // 本服务端的分块响应必带 Content-Range；缺失说明链路异常，宁可重试也不把短包当完整音频
    if (range === null) throw new Error("chunk_range_missing");
    if (range.start !== offset) throw new Error("chunk_range_mismatch");
    if (range.end - range.start + 1 !== bytes.byteLength) throw new Error("chunk_short_body");
    return {
      status: 206,
      bytes,
      end: range.end,
      total: range.total,
      type: res.headers.get("content-type"),
    };
  } catch (err) {
    if (signal?.aborted === true) throw abortError();
    if (timedOut) throw new Error("chunk_timeout");
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function fetchAudioBlob(source: AudioChunkSource, options: FetchAudioOptions = {}): Promise<FetchedAudio> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const chunkBytes = Math.max(1, options.chunkBytes ?? AUDIO_CHUNK_BYTES);
  const timeoutMs = options.chunkTimeoutMs ?? AUDIO_CHUNK_TIMEOUT_MS;
  const attempts = Math.max(1, options.attempts ?? AUDIO_CHUNK_ATTEMPTS);
  const retryDelayMs = options.retryDelayMs ?? RETRY_BASE_MS;
  const url = chunkStreamUrl(source);
  const parts: Uint8Array[] = [];
  let received = 0;
  let total: number | null = null;
  let type = "application/octet-stream";
  let offset = 0;

  for (;;) {
    throwIfAborted(options.signal);
    const end = offset + chunkBytes - 1;
    let chunk: ChunkData | null = null;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        chunk = await readChunk(fetchImpl, url, offset, end, timeoutMs, options.signal);
        break;
      } catch (err) {
        if (options.signal?.aborted === true) throw abortError();
        lastError = err;
        if (attempt < attempts) await delay(retryDelayMs * attempt, options.signal);
      }
    }
    if (chunk === null) {
      const reason = lastError instanceof Error && lastError.message !== "" ? `:${lastError.message}` : "";
      throw new Error(`audio_chunk_failed:${offset}${reason}`);
    }
    if (chunk.type !== null && chunk.type !== "") type = chunk.type;
    parts.push(chunk.bytes);
    received += chunk.bytes.byteLength;
    if (chunk.total !== null) total = chunk.total;
    if (options.maxBytes !== undefined && (received > options.maxBytes || (total !== null && total > options.maxBytes))) {
      throw new Error("audio_too_large");
    }
    options.onProgress?.(received, total);
    if (chunk.status === 200) break;
    const requested = end - offset + 1;
    offset = chunk.end + 1;
    if (total !== null) {
      if (offset >= total) break;
    } else if (chunk.bytes.byteLength < requested) {
      // 没有总长度信息时，短块只能当作末尾
      break;
    }
  }

  const blob = new Blob(parts, { type });
  return { blob, bytes: received, type, totalBytes: total };
}
