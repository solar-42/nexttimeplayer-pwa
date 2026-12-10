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

const inflight = new Map<string, Promise<AudioCacheMeta>>();

export async function getCachedMeta(bvid: string, cid: string): Promise<AudioCacheMeta | undefined> {
  return db.audioCache.get(audioCacheKey(bvid, cid));
}

export async function cacheTrack(track: CacheableTrack, options: CacheTrackOptions = {}): Promise<AudioCacheMeta> {
  const key = audioCacheKey(track.bvid, track.cid);
  const existing = inflight.get(key);
  if (existing) return existing;
  const task = runCache(track, key, options).finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, task);
  return task;
}

async function runCache(track: CacheableTrack, key: string, options: CacheTrackOptions): Promise<AudioCacheMeta> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = `/api/bili/stream?bvid=${encodeURIComponent(track.bvid)}&cid=${encodeURIComponent(track.cid)}&q=high&full=1`;
  const res = await fetchImpl(url, { signal: options.signal });
  if (!res.ok || res.body === null) throw new Error(`cache fetch -> HTTP ${res.status}`);
  const totalHeader = res.headers.get("content-length");
  const totalBytes = totalHeader === null ? null : Number(totalHeader);
  const cache = await caches.open(AUDIO_CACHE_NAME);
  const putDone = cache.put(key, res.clone());
  let received = 0;
  const reader = res.body.getReader();
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      received += chunk.value.byteLength;
      options.onProgress?.(received, totalBytes);
    }
    await putDone;
  } catch (err) {
    await putDone.catch(() => undefined);
    await cache.delete(key).catch(() => undefined);
    throw err;
  }
  if (received === 0) {
    await cache.delete(key).catch(() => undefined);
    throw new Error("empty_audio_body");
  }
  const meta: AudioCacheMeta = {
    key,
    bvid: track.bvid,
    cid: track.cid,
    title: track.title,
    eventId: track.eventId,
    bytes: totalBytes ?? received,
    cachedAt: Date.now(),
  };
  await db.audioCache.put(meta);
  return meta;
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
  return rows.reduce((sum, row) => sum + row.bytes, 0);
}

export async function cleanupOldest(limitBytes: number = CACHE_CAP_BYTES): Promise<number> {
  let total = await totalCachedBytes();
  if (total <= limitBytes) return 0;
  const rows = await db.audioCache.toCollection().sortBy("cachedAt");
  let deleted = 0;
  for (const row of rows) {
    if (total <= limitBytes) break;
    await deleteTrack(row.key);
    total -= row.bytes;
    deleted += 1;
  }
  return deleted;
}
