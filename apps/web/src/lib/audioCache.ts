import { fetchAudioBlob } from "./audioChunks";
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
  // 分块 Range 下载：每块独立超时并带镜像重试，坏镜像只拖慢一块而不是整段下载
  const audio = await fetchAudioBlob(
    { bvid: track.bvid, cid: track.cid, quality: "high" },
    { fetchImpl: options.fetchImpl, signal: options.signal, onProgress: options.onProgress },
  );
  const cache = await caches.open(AUDIO_CACHE_NAME);
  try {
    await cache.put(key, new Response(audio.blob, { headers: { "content-type": audio.type } }));
  } catch (err) {
    await cache.delete(key).catch(() => undefined);
    throw err;
  }
  const meta: AudioCacheMeta = {
    key,
    bvid: track.bvid,
    cid: track.cid,
    title: track.title,
    eventId: track.eventId,
    bytes: audio.bytes,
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
