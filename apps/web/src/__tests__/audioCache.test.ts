import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUDIO_CACHE_NAME,
  audioCacheKey,
  cacheTrack,
  cleanupOldest,
  deleteEvent,
  deleteTrack,
  getCachedMeta,
  listCached,
  totalCachedBytes,
} from "../lib/audioCache";
import { db } from "../lib/db";

const track = { bvid: "BV1Md4y1T7VW", cid: "111", title: "云烟成雨", eventId: "evt-1" };

function audioResponse(bytes: number[]): Response {
  return new Response(new Blob([new Uint8Array(bytes)]), {
    status: 200,
    headers: { "content-type": "audio/mp4", "content-length": String(bytes.length) },
  });
}

beforeEach(async () => {
  await db.audioCache.clear();
  const names = await caches.keys();
  await Promise.all(names.map((name) => caches.delete(name)));
  vi.restoreAllMocks();
});

describe("audioCache", () => {
  it("downloads the full stream into Cache Storage and registers metadata", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => audioResponse([1, 2, 3, 4]));
    const progress: number[] = [];
    const meta = await cacheTrack(track, { fetchImpl, onProgress: (received) => progress.push(received) });
    expect(fetchImpl).toHaveBeenCalledWith("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=high&full=1", expect.anything());
    expect(meta.bytes).toBe(4);
    expect(progress.at(-1)).toBe(4);
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const hit = await cache.match(audioCacheKey("BV1Md4y1T7VW", "111"));
    expect(hit).toBeDefined();
    expect((await hit!.blob()).size).toBe(4);
    expect((await getCachedMeta("BV1Md4y1T7VW", "111"))?.title).toBe("云烟成雨");
  });

  it("reuses an in-flight download for the same track", async () => {
    let resolveFetch: (res: Response) => void = () => undefined;
    const fetchImpl = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const first = cacheTrack(track, { fetchImpl });
    const second = cacheTrack(track, { fetchImpl });
    resolveFetch(audioResponse([9]));
    await Promise.all([first, second]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects on upstream errors without registering metadata", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("boom", { status: 502 }));
    await expect(cacheTrack(track, { fetchImpl })).rejects.toThrow("HTTP 502");
    expect(await getCachedMeta("BV1Md4y1T7VW", "111")).toBeUndefined();
    expect(await listCached()).toEqual([]);
  });

  it("deletes the metadata row and the cache entry together", async () => {
    const key = audioCacheKey("BV1", "1");
    await db.audioCache.put({ key, bvid: "BV1", cid: "1", title: "t", eventId: "evt-1", bytes: 3, cachedAt: 1 });
    const cache = await caches.open(AUDIO_CACHE_NAME);
    await cache.put(key, audioResponse([1, 2, 3]));
    await deleteTrack(key);
    expect(await db.audioCache.get(key)).toBeUndefined();
    expect(await cache.match(key)).toBeUndefined();
  });

  it("deletes every track cached for an event", async () => {
    await db.audioCache.bulkPut([
      { key: audioCacheKey("BV1", "1"), bvid: "BV1", cid: "1", title: "a", eventId: "evt-1", bytes: 1, cachedAt: 1 },
      { key: audioCacheKey("BV1", "2"), bvid: "BV1", cid: "2", title: "b", eventId: "evt-1", bytes: 1, cachedAt: 2 },
      { key: audioCacheKey("BV1", "3"), bvid: "BV1", cid: "3", title: "c", eventId: "evt-2", bytes: 1, cachedAt: 3 },
    ]);
    await deleteEvent("evt-1");
    expect((await listCached()).map((row) => row.eventId)).toEqual(["evt-2"]);
  });

  it("evicts the oldest tracks until the byte budget is met", async () => {
    await db.audioCache.bulkPut([
      { key: audioCacheKey("BV1", "1"), bvid: "BV1", cid: "1", title: "old", eventId: "evt-1", bytes: 600, cachedAt: 100 },
      { key: audioCacheKey("BV1", "2"), bvid: "BV1", cid: "2", title: "mid", eventId: "evt-1", bytes: 600, cachedAt: 200 },
      { key: audioCacheKey("BV1", "3"), bvid: "BV1", cid: "3", title: "new", eventId: "evt-1", bytes: 600, cachedAt: 300 },
    ]);
    expect(await totalCachedBytes()).toBe(1800);
    const deleted = await cleanupOldest(1300);
    expect(deleted).toBe(1);
    expect((await listCached()).map((row) => row.title)).toEqual(["mid", "new"]);
    expect(await totalCachedBytes()).toBe(1200);
  });
});
