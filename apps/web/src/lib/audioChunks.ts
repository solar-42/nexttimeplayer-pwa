export const AUDIO_CHUNK_BYTES = 2 * 1024 * 1024;
export const AUDIO_CHUNK_TIMEOUT_MS = 30_000;
export const AUDIO_CHUNK_ATTEMPTS = 3;
export const AUDIO_CACHE_MAX_BYTES = 256 * 1024 * 1024;
export const AUDIO_CHUNK_CONCURRENCY = 3;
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
  chunkBytes?: number;
  chunkTimeoutMs?: number;
  attempts?: number;
  retryDelayMs?: number;
  maxBytes?: number;
  concurrency?: number;
}

export interface AudioChunk {
  bytes: Uint8Array<ArrayBuffer>;
  total: number;
  type: string;
  representation: string | null;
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
  maxBytes: number | undefined,
): Promise<AudioChunk> {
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
      await res.body?.cancel().catch(() => undefined);
      throw new Error("unexpected_full_body");
    }
    if (res.status !== 206) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP ${res.status}`);
    }
    const range = parseContentRange(res.headers.get("content-range"));
    if (range === null) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error("chunk_range_missing");
    }
    if (range.total === null || !Number.isSafeInteger(range.total) || range.total <= 0) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error("chunk_total_missing");
    }
    if (maxBytes !== undefined && range.total > maxBytes) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error("audio_too_large");
    }
    const requestedLength = end - offset + 1;
    const expectedLength = range.end - range.start + 1;
    const contentLength = res.headers.get("content-length");
    if (
      range.start !== offset || range.end >= range.total || range.end > end ||
      (range.end < end && range.end !== range.total - 1) || expectedLength <= 0 || expectedLength > requestedLength ||
      (contentLength !== null && Number(contentLength) !== expectedLength)
    ) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error("chunk_range_mismatch");
    }
    const type = res.headers.get("content-type");
    if (!type) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error("chunk_content_type_missing");
    }
    const reader = res.body?.getReader();
    if (!reader) throw new Error("chunk_short_body");
    const bytes = new Uint8Array(expectedLength);
    let received = 0;
    let completed = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          completed = true;
          break;
        }
        if (received + value.byteLength > expectedLength) throw new Error("chunk_long_body");
        bytes.set(value, received);
        received += value.byteLength;
      }
    } finally {
      if (!completed) void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
    if (received !== expectedLength) throw new Error("chunk_short_body");
    return {
      bytes,
      total: range.total,
      type,
      representation: res.headers.get("x-audio-representation"),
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

export async function* readAudioChunks(
  source: AudioChunkSource,
  options: FetchAudioOptions = {},
): AsyncGenerator<AudioChunk, void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const chunkBytes = Math.max(1, options.chunkBytes ?? AUDIO_CHUNK_BYTES);
  const timeoutMs = options.chunkTimeoutMs ?? AUDIO_CHUNK_TIMEOUT_MS;
  const attempts = Math.max(1, options.attempts ?? AUDIO_CHUNK_ATTEMPTS);
  const retryDelayMs = options.retryDelayMs ?? RETRY_BASE_MS;
  const concurrency = Math.max(1, options.concurrency ?? AUDIO_CHUNK_CONCURRENCY);
  const url = chunkStreamUrl(source);

  // 并行窗口内的任一块失败即取消其余在途请求，避免白耗流量
  const group = new AbortController();
  const onOuterAbort = (): void => group.abort();
  options.signal?.addEventListener("abort", onOuterAbort, { once: true });
  const signal = group.signal;

  const fetchWithRetries = async (
    offset: number,
    expected: Pick<AudioChunk, "total" | "type" | "representation"> | undefined,
  ): Promise<AudioChunk> => {
    const end = offset + chunkBytes - 1;
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const candidate = await readChunk(fetchImpl, url, offset, end, timeoutMs, signal, options.maxBytes);
        if (expected !== undefined && (
          candidate.total !== expected.total || candidate.type !== expected.type ||
          candidate.representation !== expected.representation
        )) throw new Error("chunk_representation_mismatch");
        return candidate;
      } catch (err) {
        if (signal.aborted) throw signal.reason;
        if (err instanceof Error && err.message === "audio_too_large") throw err;
        lastError = err;
        if (attempt < attempts) await delay(retryDelayMs * attempt, signal);
      }
    }
    const reason = lastError instanceof Error && lastError.message !== "" ? `:${lastError.message}` : "";
    throw new Error(`audio_chunk_failed:${offset}${reason}`);
  };

  try {
    throwIfAborted(options.signal);
    // 第一块单独拿：先确定 total/type/representation，其余块的偏移才可预知并行
    const first = await fetchWithRetries(0, undefined);
    const expected = { total: first.total, type: first.type, representation: first.representation };
    yield first;
    let offset = first.bytes.byteLength;
    if (offset >= expected.total) return;
    if (offset < chunkBytes) {
      // 服务端返回了非整块的短块（偏移不可预知）：退回串行逐块推进
      while (offset < expected.total) {
        throwIfAborted(options.signal);
        const chunk = await fetchWithRetries(offset, expected);
        offset += chunk.bytes.byteLength;
        yield chunk;
      }
      return;
    }

    const offsets: number[] = [];
    for (let at = offset; at < expected.total; at += chunkBytes) offsets.push(at);
    const pending = new Map<number, Promise<AudioChunk>>();
    let launched = 0;
    const launchWindow = (uptoIndex: number): void => {
      while (launched < offsets.length && launched <= uptoIndex + concurrency - 1) {
        const index = launched;
        launched += 1;
        const promise = fetchWithRetries(offsets[index] as number, expected);
        // 后续块先耗尽重试时，立即取消前面的慢请求，保留首个失败原因。
        void promise.catch((error) => group.abort(error));
        pending.set(index, promise);
      }
    };
    for (let index = 0; index < offsets.length; index += 1) {
      signal.throwIfAborted();
      launchWindow(index);
      const chunk = await pending.get(index);
      signal.throwIfAborted();
      pending.delete(index);
      if (chunk === undefined) throw new Error(`audio_chunk_failed:${offsets[index]}`);
      yield chunk;
    }
  } catch (err) {
    throw signal.aborted ? signal.reason : err;
  } finally {
    group.abort();
    options.signal?.removeEventListener("abort", onOuterAbort);
  }
}
