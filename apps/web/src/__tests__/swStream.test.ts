import { describe, expect, it, vi } from "vitest";
import { chunkStreamUrl } from "../lib/audioChunks";
import {
  AudioFillController,
  isWebKitLike,
  offlineKeyFor,
  parseStreamParams,
  serveBlobResponse,
} from "../sw/stream";

function streamUrl(path: string): URL {
  return new URL(path, "https://live.test");
}

function makeBlob(bytes: number[]): Blob {
  return new Blob([new Uint8Array(bytes)], { type: "audio/mp4" });
}

describe("isWebKitLike", () => {
  it("detects desktop and iOS WebKit engines", () => {
    expect(
      isWebKitLike(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
      ),
    ).toBe(true);
    expect(
      isWebKitLike(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(true);
  });

  it("treats iOS WebKit-shell browsers (all WebKit engines) as WebKit", () => {
    expect(
      isWebKitLike(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
      ),
    ).toBe(true);
    expect(
      isWebKitLike(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15",
      ),
    ).toBe(true);
  });

  it("excludes Chromium and Firefox engines", () => {
    expect(
      isWebKitLike(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      ),
    ).toBe(false);
    expect(
      isWebKitLike(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Edg/131.0.0.0 Safari/537.36",
      ),
    ).toBe(false);
    expect(isWebKitLike("Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe(
      false,
    );
  });
});

describe("parseStreamParams", () => {
  it("extracts identifiers, quality, full and chunk flags", () => {
    const params = parseStreamParams(streamUrl("/api/bili/stream?bvid=BV1&cid=222&q=low&full=1"));
    expect(params).toEqual({ bvid: "BV1", cid: "222", quality: "low", full: true, chunk: false });
    const chunk = parseStreamParams(streamUrl("/api/bili/stream?bvid=BV1&cid=222&chunk=1"));
    expect(chunk).toEqual({ bvid: "BV1", cid: "222", quality: "high", full: false, chunk: true });
  });

  it("defaults the quality to high and the flags to false", () => {
    const params = parseStreamParams(streamUrl("/api/bili/stream?bvid=BV1&cid=222"));
    expect(params).toEqual({ bvid: "BV1", cid: "222", quality: "high", full: false, chunk: false });
  });

  it("returns null without bvid or cid", () => {
    expect(parseStreamParams(streamUrl("/api/bili/stream?cid=222"))).toBeNull();
    expect(parseStreamParams(streamUrl("/api/bili/stream?bvid=BV1"))).toBeNull();
  });
});

describe("offlineKeyFor / chunkStreamUrl", () => {
  it("reuses the audio cache key layout and the chunked relay url", () => {
    expect(offlineKeyFor("BV1", "222")).toBe("https://offline.local/audio/BV1/222");
    expect(chunkStreamUrl({ bvid: "BV1", cid: "222", quality: "low" })).toBe(
      "/api/bili/stream?bvid=BV1&cid=222&q=low&chunk=1",
    );
  });
});

describe("serveBlobResponse", () => {
  it("serves an exact 206 slice for a single range", async () => {
    const blob = makeBlob([0, 1, 2, 3, 4, 5, 6, 7]);
    const request = new Request("https://offline.local/audio/BV1/222", { headers: { range: "bytes=2-4" } });
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 2-4/8");
    expect(response.headers.get("content-length")).toBe("3");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4]));
  });

  it("serves the whole blob without a range header", async () => {
    const blob = makeBlob([0, 1, 2, 3]);
    const request = new Request("https://offline.local/audio/BV1/222");
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([0, 1, 2, 3]));
  });

  it("answers 416 for a range starting beyond the blob", () => {
    const blob = makeBlob([0, 1, 2, 3]);
    const request = new Request("https://offline.local/audio/BV1/222", { headers: { range: "bytes=9-" } });
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe("bytes */4");
  });

  it("falls back to 200 for multi-range headers", async () => {
    const blob = makeBlob([0, 1, 2, 3]);
    const request = new Request("https://offline.local/audio/BV1/222", { headers: { range: "bytes=0-1,3-4" } });
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(200);
  });
});

function audioResponse(body: number[], contentLength?: number): Response {
  const blob = makeBlob(body);
  const headers = new Headers({ "content-type": "audio/mp4" });
  headers.set("content-length", String(contentLength ?? body.length));
  return new Response(blob, { status: 200, headers });
}

// 声明总长度超过上限的首块：helper 收到后会立即放弃，不会继续拉取
function oversizedRangeResponse(body: number[], total: number): Response {
  return new Response(makeBlob(body), {
    status: 206,
    headers: { "content-type": "audio/mp4", "content-range": `bytes 0-${body.length - 1}/${total}` },
  });
}

async function createCache(): Promise<Cache> {
  return (await caches.open(`stream-test-${Math.random().toString(36).slice(2)}`)) as unknown as Cache;
}

const fillSource = { bvid: "BV1", cid: "222" };

describe("AudioFillController", () => {
  it("downloads the whole track once through chunked ranges and commits it to the cache", async () => {
    const cache = await createCache();
    const fetchImpl = vi.fn(async () => audioResponse([1, 2, 3, 4]));
    const filler = new AudioFillController({ fetchImpl, openCache: async () => cache });
    filler.ensure("key", fillSource);
    filler.ensure("key", fillSource);
    await filler.pending("key");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith("/api/bili/stream?bvid=BV1&cid=222&q=high&chunk=1", expect.anything());
    const stored = await cache.match("key");
    expect(stored).toBeDefined();
    expect(new Uint8Array(await (await stored!.blob()).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("does not start fills when shouldFill vetoes (save-data)", async () => {
    const cache = await createCache();
    const fetchImpl = vi.fn(async () => audioResponse([1]));
    const filler = new AudioFillController({ fetchImpl, openCache: async () => cache, shouldFill: () => false });
    filler.ensure("key", fillSource);
    expect(filler.pending("key")).toBeUndefined();
    await Promise.resolve();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("skips oversized tracks and retries only after the cooldown", async () => {
    const cache = await createCache();
    const total = 2 + 1024;
    const fetchImpl = vi.fn(async () => oversizedRangeResponse([1, 2], total));
    let now = 0;
    const filler = new AudioFillController({
      fetchImpl,
      openCache: async () => cache,
      maxBytes: 1024,
      retryMs: 60_000,
      now: () => now,
    });
    filler.ensure("key", fillSource);
    await filler.pending("key");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await cache.match("key")).toBeUndefined();
    filler.ensure("key", fillSource);
    await Promise.resolve();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    now = 60_001;
    filler.ensure("key", fillSource);
    await filler.pending("key");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("records failures and stays quiet during the cooldown", async () => {
    const cache = await createCache();
    const fetchImpl = vi.fn(async () => new Response("boom", { status: 502 }));
    let now = 0;
    const filler = new AudioFillController({
      fetchImpl,
      openCache: async () => cache,
      retryMs: 1000,
      now: () => now,
    });
    filler.ensure("key", fillSource);
    await filler.pending("key");
    expect(await cache.match("key")).toBeUndefined();
    filler.ensure("key", fillSource);
    await Promise.resolve();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    now = 1001;
    filler.ensure("key", fillSource);
    await filler.pending("key");
    expect(fetchImpl).toHaveBeenCalledTimes(6);
  });
});
