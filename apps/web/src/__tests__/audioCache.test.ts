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
  setStreamingTrack,
  PLAYBACK_HAS_PRIORITY,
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

// 模拟 B站 音轨镜像，按请求范围返回对应字节。
function rangedServer(file: number[], seen: string[] = []): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>(async (_url, init) => {
    const range = rangeOf(init);
    seen.push(range);
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    if (match === null) return new Response("bad range", { status: 416 });
    const start = Number(match[1]);
    if (start >= file.length) return new Response(null, { status: 416 });
    const end = Math.min(Number(match[2]), file.length - 1);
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
  setStreamingTrack(null);
  await db.audioCache.clear();
  const names = await caches.keys();
  await Promise.all(names.map((name) => caches.delete(name)));
  vi.restoreAllMocks();
});

describe("audioCache", () => {
  it("streams a 185 MiB track in 93 ranges before committing metadata", async () => {
    const total = 194_250_960;
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const match = /^bytes=(\d+)-(\d+)$/.exec(rangeOf(init));
      if (!match) return new Response(null, { status: 416 });
      const start = Number(match[1]);
      const end = Math.min(Number(match[2]), total - 1);
      return new Response(new Uint8Array(end - start + 1), {
        status: 206,
        headers: { "content-type": "video/mp4", "content-range": `bytes ${start}-${end}/${total}` },
      });
    });
    let count = 0;
    vi.spyOn(cache, "put").mockImplementation(async (_key, response) => {
      expect(response.headers.get("content-type")).toBe("video/mp4");
      expect(response.headers.get("content-length")).toBe(String(total));
      expect(await getCachedMeta(track.bvid, track.cid)).toBeUndefined();
      const reader = response.body!.getReader();
      let bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        count += 1;
        // 并行窗口最多预取 3 块，写盘仍逐块顺序推进
        expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(count + 2);
        expect(fetchImpl.mock.calls.length).toBeGreaterThanOrEqual(count);
      }
      expect(bytes).toBe(total);
    });
    const onProgress = vi.fn();
    const meta = await cacheTrack(track, { fetchImpl, onProgress });
    expect(count).toBe(93);
    expect(meta.bytes).toBe(total);
    expect(onProgress).toHaveBeenLastCalledWith(total, total);
    expect((await getCachedMeta(track.bvid, track.cid))?.bytes).toBe(total);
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
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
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

  it("rejects a conflicting content length", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(new Blob([new Uint8Array([1, 2, 3, 4])]), {
          status: 206,
          headers: { "content-type": "audio/mp4", "content-length": "abc", "content-range": "bytes 0-3/4" },
        }),
    );
    await expect(cacheTrack(track, { fetchImpl })).rejects.toThrow("chunk_range_mismatch");
    expect(await getCachedMeta(track.bvid, track.cid)).toBeUndefined();
  });

  it("continues a shared task after one caller cancels", async () => {
    const controller = new AbortController();
    const fetchImpl = rangedServer([1, 2, 3]);
    const first = cacheTrack(track, { fetchImpl, signal: controller.signal });
    const second = cacheTrack(track, { fetchImpl });
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    await expect(second).resolves.toMatchObject({ bytes: 3 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("cancels a partial write and blocks another cache attempt while the same track streams", async () => {
    const chunkSize = 2 * 1024 * 1024;
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      if (rangeOf(init) === "bytes=0-2097151") {
        return new Response(new Uint8Array(chunkSize), {
          status: 206,
          headers: { "content-type": "audio/mp4", "content-range": `bytes 0-${chunkSize - 1}/${chunkSize + 1}` },
        });
      }
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
    });
    const result = cacheTrack(track, { fetchImpl });
    const rejected = expect(result).rejects.toMatchObject({ message: PLAYBACK_HAS_PRIORITY });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    setStreamingTrack(track);
    await rejected;
    const cache = await caches.open(AUDIO_CACHE_NAME);
    expect(await cache.match(audioCacheKey(track.bvid, track.cid))).toBeUndefined();
    expect(await getCachedMeta(track.bvid, track.cid)).toBeUndefined();
    await expect(cacheTrack(track, { fetchImpl })).rejects.toMatchObject({ message: PLAYBACK_HAS_PRIORITY });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("leaves no cache metadata if Cache Storage rejects the write", async () => {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    vi.spyOn(cache, "put").mockRejectedValue(new DOMException("quota", "QuotaExceededError"));
    await expect(cacheTrack(track, { fetchImpl: rangedServer([1, 2, 3]) }))
      .rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(await cache.match(audioCacheKey(track.bvid, track.cid))).toBeUndefined();
    expect(await getCachedMeta(track.bvid, track.cid)).toBeUndefined();
  });

  it("skips the write when the declared size exceeds the offline limit", async () => {
    const cache = await caches.open(AUDIO_CACHE_NAME);
    const put = vi.spyOn(cache, "put");
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, {
      status: 206,
      headers: { "content-type": "audio/mp4", "content-range": "bytes 0-2097151/268435457" },
    }));
    await expect(cacheTrack(track, { fetchImpl })).rejects.toThrow("audio_too_large");
    expect(put).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await getCachedMeta(track.bvid, track.cid)).toBeUndefined();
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
