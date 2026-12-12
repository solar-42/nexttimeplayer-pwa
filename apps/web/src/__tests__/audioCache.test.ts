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

function rangeOf(init?: RequestInit): string {
  return (init?.headers as Record<string, string> | undefined)?.Range ?? "";
}

// 模拟 B站 音轨镜像：按请求起点返回下一段，chunkSize 控制每次实际返回的块大小
function rangedServer(file: number[], chunkSize: number, seen: string[] = []): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>(async (_url, init) => {
    const range = rangeOf(init);
    seen.push(range);
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    if (match === null) return new Response("bad range", { status: 416 });
    const start = Number(match[1]);
    if (start >= file.length) return new Response(null, { status: 416 });
    const end = Math.min(Number(match[2]), start + chunkSize - 1, file.length - 1);
    const body = new Uint8Array(file.slice(start, end + 1));
    return new Response(new Blob([body]), {
      status: 206,
      headers: {
        "content-type": "audio/mp4",
        "content-length": String(body.byteLength),
        "content-range": `bytes ${start}-${end}/${file.length}`,
      },
    });
  });
}

beforeEach(async () => {
  await db.audioCache.clear();
  const names = await caches.keys();
  await Promise.all(names.map((name) => caches.delete(name)));
  vi.restoreAllMocks();
});

describe("audioCache", () => {
  it("downloads the track in sequential range chunks into Cache Storage", async () => {
    const file = Array.from({ length: 12 }, (_, i) => i + 1);
    const ranges: string[] = [];
    const fetchImpl = rangedServer(file, 5, ranges);
    const progress: Array<[number, number | null]> = [];
    const meta = await cacheTrack(track, { fetchImpl, onProgress: (received, total) => progress.push([received, total]) });
    expect(fetchImpl).toHaveBeenCalledWith("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=high&chunk=1", expect.anything());
    expect(ranges).toEqual(["bytes=0-2097151", "bytes=5-2097156", "bytes=10-2097161"]);
    expect(meta.bytes).toBe(12);
    expect(progress).toEqual([
      [5, 12],
      [10, 12],
      [12, 12],
    ]);
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const hit = await cache.match(audioCacheKey("BV1Md4y1T7VW", "111"));
    expect(hit).toBeDefined();
    expect((await hit!.blob()).size).toBe(12);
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
    resolveFetch(
      new Response(new Blob([new Uint8Array([9])]), {
        status: 206,
        headers: { "content-type": "audio/mp4", "content-range": "bytes 0-0/1" },
      }),
    );
    await Promise.all([first, second]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects on upstream errors without registering metadata", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("boom", { status: 502 }));
    await expect(cacheTrack(track, { fetchImpl })).rejects.toThrow("audio_chunk_failed");
    expect(await getCachedMeta("BV1Md4y1T7VW", "111")).toBeUndefined();
    expect(await listCached()).toEqual([]);
  });

  it("uses the received byte count even when content-length lies", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(new Blob([new Uint8Array([1, 2, 3, 4])]), {
          status: 206,
          headers: { "content-type": "audio/mp4", "content-length": "abc", "content-range": "bytes 0-3/4" },
        }),
    );
    const meta = await cacheTrack(track, { fetchImpl });
    expect(meta.bytes).toBe(4);
    expect((await getCachedMeta(track.bvid, track.cid))?.bytes).toBe(4);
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

  it("ignores non-finite byte rows when totalling and cleaning up the cache", async () => {
    await db.audioCache.bulkPut([
      { key: audioCacheKey("BV1", "1"), bvid: "BV1", cid: "1", title: "nan", eventId: "evt-1", bytes: Number.NaN, cachedAt: 100 },
      { key: audioCacheKey("BV1", "2"), bvid: "BV1", cid: "2", title: "inf", eventId: "evt-1", bytes: Number.POSITIVE_INFINITY, cachedAt: 150 },
      { key: audioCacheKey("BV1", "3"), bvid: "BV1", cid: "3", title: "mid", eventId: "evt-1", bytes: 600, cachedAt: 200 },
      { key: audioCacheKey("BV1", "4"), bvid: "BV1", cid: "4", title: "new", eventId: "evt-1", bytes: 600, cachedAt: 300 },
    ]);
    // 非有限字节按 0 计，坏行不得让总量变 NaN/Infinity
    expect(await totalCachedBytes()).toBe(1200);
    // 清理只删到配额为止：坏行（按 0 计）先删，之后的 mid 删完即停，最新的行必须保留
    const deleted = await cleanupOldest(700);
    expect(deleted).toBe(3);
    expect((await listCached()).map((row) => row.title)).toEqual(["new"]);
  });
});
