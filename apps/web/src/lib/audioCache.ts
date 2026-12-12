import { timeoutSignal } from "./abort";
import { db, type AudioCacheMeta } from "./db";

export const AUDIO_CACHE_NAME = "audio-v1";
export const CACHE_CAP_BYTES = 1024 * 1024 * 1024;
// 自动缓存与兜底下载共用：卡死的转发连接若无超时会让 inflight 永挂，拖垮同曲所有重试
const CACHE_FETCH_TIMEOUT_MS = 120_000;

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
  const res = await fetchImpl(url, { signal: options.signal ?? timeoutSignal(CACHE_FETCH_TIMEOUT_MS) });
  if (!res.ok || res.body === null) throw new Error(`cache fetch -> HTTP ${res.status}`);
  const totalHeader = res.headers.get("content-length");
  // 上游头不可信：非数字/Infinity/非正值一律视为未知，字节数以实际读到的为准，
  // 否则 NaN/Infinity 会污染容量预算并让 LRU 清空全部缓存
  const parsed = totalHeader === null ? null : Number(totalHeader);
  const totalBytes = parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  // 先完整读入内存再写入缓存：iOS Safari 对 clone 流式响应的 tee 行为不可靠，
  // 分块缓存会偶发空写；单曲几 MB 内存开销可接受，换写入的确定性
  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = res.body.getReader();
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    chunks.push(chunk.value);
    received += chunk.value.byteLength;
    options.onProgress?.(received, totalBytes);
  }
  if (received === 0) throw new Error("empty_audio_body");
  const type = res.headers.get("content-type") ?? "application/octet-stream";
  const cache = await caches.open(AUDIO_CACHE_NAME);
  try {
    await cache.put(key, new Response(new Blob(chunks, { type }), { headers: { "content-type": type } }));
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
    bytes: received,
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
