import { AUDIO_CACHE_MAX_BYTES, readAudioChunks } from "./audioChunks";
import { db, type AudioCacheMeta } from "./db";

export const AUDIO_CACHE_NAME = "audio-v1";
export const CACHE_CAP_BYTES = 1024 * 1024 * 1024;

export function audioCacheKey(bvid: string, cid: string): string {
  return `https://offline.local/audio/${bvid}/${cid}`;
}

export interface CacheTrackOptions {
  fetchImpl?: typeof fetch;
  onProgress?: (receivedBytes: number, totalBytes: number | null) => void;
  signal?: AbortSignal;
}

export interface CacheableTrack {
  bvid: string;
  cid: string;
  title: string;
  eventId: string;
}

type Progress = NonNullable<CacheTrackOptions["onProgress"]>;

interface CacheTask {
  controller: AbortController;
  promise: Promise<AudioCacheMeta>;
  listeners: Set<Progress>;
}

const inflight = new Map<string, CacheTask>();
let streamingKey: string | null = null;

export const PLAYBACK_HAS_PRIORITY = "audio_playback_has_priority";

export function setStreamingTrack(track: Pick<CacheableTrack, "bvid" | "cid"> | null): void {
  streamingKey = track === null ? null : audioCacheKey(track.bvid, track.cid);
  if (streamingKey !== null) {
    inflight.get(streamingKey)?.controller.abort(new DOMException(PLAYBACK_HAS_PRIORITY, "AbortError"));
  }
}

export async function getCachedMeta(bvid: string, cid: string): Promise<AudioCacheMeta | undefined> {
  return db.audioCache.get(audioCacheKey(bvid, cid));
}

export async function cacheTrack(track: CacheableTrack, options: CacheTrackOptions = {}): Promise<AudioCacheMeta> {
  const key = audioCacheKey(track.bvid, track.cid);
  const { signal, onProgress } = options;
  signal?.throwIfAborted();
  if (key === streamingKey) throw new DOMException(PLAYBACK_HAS_PRIORITY, "AbortError");
  let task = inflight.get(key);
  if (task?.controller.signal.aborted === true) {
    await waitForCaller(task.promise.catch(() => undefined), signal);
    return cacheTrack(track, options);
  }
  if (task === undefined) {
    const controller = new AbortController();
    const listeners = new Set<Progress>();
    const promise = runCache(track, key, options.fetchImpl, controller.signal, (received, total) => {
      for (const listener of listeners) listener(received, total);
    }).finally(() => inflight.delete(key));
    task = { controller, listeners, promise };
    inflight.set(key, task);
  }

  // 每个调用占一个订阅，即使它没有进度回调。
  const subscription: Progress = (received, total) => onProgress?.(received, total);
  task.listeners.add(subscription);
  try {
    return await waitForCaller(task.promise, signal);
  } finally {
    task.listeners.delete(subscription);
    if (task.listeners.size === 0 && inflight.get(key) === task) task.controller.abort();
  }
}

function waitForCaller<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener("abort", abort, { once: true });
    void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

async function runCache(
  track: CacheableTrack,
  key: string,
  fetchImpl: typeof fetch | undefined,
  signal: AbortSignal,
  onProgress: (received: number, total: number) => void,
): Promise<AudioCacheMeta> {
  const cache = await caches.open(AUDIO_CACHE_NAME);
  const existing = await db.audioCache.get(key);
  if (existing !== undefined && await cache.match(key) !== undefined) return existing;

  const download = new AbortController();
  const abortDownload = (): void => download.abort(signal.reason);
  signal.addEventListener("abort", abortDownload, { once: true });
  const chunks = readAudioChunks(
    { bvid: track.bvid, cid: track.cid, quality: "high" },
    { fetchImpl, signal: download.signal, maxBytes: AUDIO_CACHE_MAX_BYTES },
  );
  let stored = false;
  let downloadError: unknown;
  try {
    signal.throwIfAborted();
    const first = await chunks.next();
    if (first.done) throw new Error("audio_incomplete");
    const { total, type } = first.value;
    const initialChunk = first.value;
    let received = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          signal.throwIfAborted();
          const next = received === 0 ? { done: false as const, value: initialChunk } : await chunks.next();
          if (next.done) throw new Error("audio_incomplete");
          const chunk = next.value;
          received += chunk.bytes.byteLength;
          controller.enqueue(chunk.bytes);
          onProgress(received, total);
          if (received === total) controller.close();
        } catch (error) {
          downloadError = error;
          controller.error(error);
        }
      },
      cancel(reason) {
        download.abort(reason);
      },
    }, { highWaterMark: 0 });
    await cache.put(key, new Response(body, {
      headers: { "content-type": type, "content-length": String(total) },
    }));
    stored = true;
    signal.throwIfAborted();
    if (received !== total) throw new Error("audio_incomplete");
    const meta: AudioCacheMeta = { key, ...track, bytes: total, cachedAt: Date.now() };
    await db.audioCache.put(meta);
    return meta;
  } catch (error) {
    if (stored) await cache.delete(key).catch(() => undefined);
    signal.throwIfAborted();
    throw downloadError ?? error;
  } finally {
    signal.removeEventListener("abort", abortDownload);
    download.abort();
    await chunks.return(undefined);
  }
}

export async function deleteTrack(key: string): Promise<void> {
  await db.audioCache.delete(key);
  await removeCacheEntry(key, true);
}

async function removeCacheEntry(key: string, retry: boolean): Promise<void> {
  try {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    await cache.delete(key);
  } catch (err) {
    if (retry) {
      await removeCacheEntry(key, false);
      return;
    }
    throw err;
  }
}

export async function deleteEvent(eventId: string): Promise<void> {
  const rows = await db.audioCache.where("eventId").equals(eventId).toArray();
  for (const row of rows) {
    await deleteTrack(row.key);
  }
}

export async function listCached(eventId?: string): Promise<AudioCacheMeta[]> {
  const rows =
    eventId === undefined
      ? await db.audioCache.toCollection().toArray()
      : await db.audioCache.where("eventId").equals(eventId).toArray();
  return rows.sort((a, b) => a.cachedAt - b.cachedAt);
}

export async function totalCachedBytes(): Promise<number> {
  const rows = await db.audioCache.toCollection().toArray();
  return rows.reduce((sum, row) => sum + (Number.isFinite(row.bytes) ? row.bytes : 0), 0);
}

export async function cleanupOldest(limitBytes: number = CACHE_CAP_BYTES): Promise<number> {
  let total = await totalCachedBytes();
  // 防御历史坏数据/溢出：总量非有限时无法做预算比较，直接放弃本次清理而不是清空全部
  if (!Number.isFinite(total)) return 0;
  if (total <= limitBytes) return 0;
  const rows = await db.audioCache.toCollection().sortBy("cachedAt");
  let deleted = 0;
  for (const row of rows) {
    if (total <= limitBytes) break;
    await deleteTrack(row.key);
    total -= Number.isFinite(row.bytes) ? row.bytes : 0;
    deleted += 1;
  }
  return deleted;
}
