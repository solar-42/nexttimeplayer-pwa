import { describe, expect, it, vi } from "vitest";
import { chunkStreamUrl, readAudioChunks, type AudioChunkSource, type FetchAudioOptions } from "../lib/audioChunks";

const FILE = Array.from({ length: 12 }, (_, i) => i + 1);
const SOURCE = { bvid: "BV1Md4y1T7VW", cid: "111" };

function rangeOf(init?: RequestInit): string {
  return (init?.headers as Record<string, string> | undefined)?.Range ?? "";
}

// 模拟镜像：按请求的 Range 返回一段，可自定义每次实际返回的块大小
function rangedFetch(file: number[], chunkSize = 4096): ReturnType<typeof vi.fn<typeof fetch>> {
  return vi.fn<typeof fetch>(async (_url, init) => {
    const range = rangeOf(init);
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    if (match === null) return new Response("bad range", { status: 416 });
    const start = Number(match[1]);
    const end = Math.min(Number(match[2]), file.length - 1, start + chunkSize - 1);
    if (start > end) return new Response(null, { status: 416 });
    return new Response(new Uint8Array(file.slice(start, end + 1)), {
      status: 206,
      headers: { "content-type": "audio/mp4", "content-range": `bytes ${start}-${end}/${file.length}` },
    });
  });
}

async function bytesOf(blob: Blob): Promise<number[]> {
  return [...new Uint8Array(await blob.arrayBuffer())];
}

interface TestOptions extends FetchAudioOptions {
  onProgress?: (received: number, total: number) => void;
}

async function collectAudio(source: AudioChunkSource, options: TestOptions) {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  let totalBytes = 0;
  let type = "";
  for await (const chunk of readAudioChunks(source, options)) {
    parts.push(chunk.bytes);
    bytes += chunk.bytes.length;
    totalBytes = chunk.total;
    type = chunk.type;
    options.onProgress?.(bytes, totalBytes);
  }
  return { blob: new Blob(parts, { type }), bytes, totalBytes, type };
}

describe("chunkStreamUrl", () => {
  it("builds the chunk endpoint with the requested quality", () => {
    expect(chunkStreamUrl(SOURCE)).toBe("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=high&chunk=1");
    expect(chunkStreamUrl({ ...SOURCE, quality: "low" })).toBe(
      "/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=low&chunk=1",
    );
  });
});

describe("readAudioChunks", () => {
  it("assembles sequential ranged chunks into one blob with progress and total", async () => {
    const fetchImpl = rangedFetch(FILE, 5);
    const progress: Array<[number, number | null]> = [];
    const result = await collectAudio(SOURCE, {
      fetchImpl,
      chunkBytes: 5,
      onProgress: (received, total) => progress.push([received, total]),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const ranges = fetchImpl.mock.calls.map((call) => (call[1]?.headers as Record<string, string>).Range);
    expect(ranges).toEqual(["bytes=0-4", "bytes=5-9", "bytes=10-14"]);
    expect(progress).toEqual([
      [5, 12],
      [10, 12],
      [12, 12],
    ]);
    expect(result.bytes).toBe(12);
    expect(result.totalBytes).toBe(12);
    expect(result.type).toBe("audio/mp4");
    expect(await bytesOf(result.blob)).toEqual(FILE);
  });

  it("retries a failed chunk and continues from the same offset", async () => {
    const success = rangedFetch(FILE, 5);
    let failures = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      const range = rangeOf(init);
      if (range === "bytes=5-9" && failures === 0) {
        failures += 1;
        throw new TypeError("network down");
      }
      return success(url, init);
    });
    const result = await collectAudio(SOURCE, { fetchImpl, retryDelayMs: 1, chunkBytes: 5 });
    expect(failures).toBe(1);
    expect(result.bytes).toBe(12);
    expect(await bytesOf(result.blob)).toEqual(FILE);
  });

  it("rejects a full response to a ranged chunk request", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(new Uint8Array(FILE), {
          status: 200,
          headers: { "content-type": "audio/mp4", "content-length": String(FILE.length) },
        }),
    );
    await expect(collectAudio(SOURCE, { fetchImpl })).rejects.toThrow("unexpected_full_body");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("retries a 206 response that lacks content-range instead of caching a partial body", async () => {
    const success = rangedFetch(FILE, 5);
    let calls = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      calls += 1;
      if (calls === 1) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 206, headers: { "content-type": "audio/mp4" } });
      }
      return success(url, init);
    });
    const result = await collectAudio(SOURCE, { fetchImpl, retryDelayMs: 1, chunkBytes: 5 });
    expect(calls).toBe(4);
    expect(result.bytes).toBe(12);
    expect(await bytesOf(result.blob)).toEqual(FILE);
  });

  it("rejects a short chunk when the total is unknown", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 206,
          headers: { "content-type": "audio/mp4", "content-range": "bytes 0-2/*" },
        }),
    );
    await expect(collectAudio(SOURCE, { fetchImpl, attempts: 1 })).rejects.toThrow("chunk_total_missing");
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 206 }));
    await expect(collectAudio(SOURCE, { fetchImpl, signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("aborts an in-flight chunk read through the external signal", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const pending = collectAudio(SOURCE, { fetchImpl, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("fails after exhausting the per-chunk attempts", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("boom", { status: 502 }));
    await expect(collectAudio(SOURCE, { fetchImpl, attempts: 2, retryDelayMs: 1 })).rejects.toThrow(
      "audio_chunk_failed:0",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("throws audio_too_large when the declared total exceeds the cap", async () => {
    const fetchImpl = rangedFetch(FILE, 5);
    await expect(collectAudio(SOURCE, { fetchImpl, chunkBytes: 5, maxBytes: 5 })).rejects.toThrow("audio_too_large");
  });

  it.each([
    { "content-range": "bytes 1-1/11" },
    { "content-type": "audio/mpeg" },
    { "x-audio-representation": "dash-30232" },
  ])("rejects a representation change (%o)", async (change) => {
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const start = Number(rangeOf(init).match(/bytes=(\d+)/)?.[1]);
      const headers = new Headers({
        "content-type": "audio/mp4",
        "content-range": `bytes ${start}-${start}/10`,
        "x-audio-representation": "dash-30280",
      });
      if (start > 0) {
        for (const [key, value] of Object.entries(change)) if (value !== undefined) headers.set(key, value);
      }
      return new Response(new Uint8Array([start]), { status: 206, headers });
    });
    await expect(collectAudio(SOURCE, { fetchImpl, chunkBytes: 1, attempts: 1 })).rejects.toThrow(
      "chunk_representation_mismatch",
    );
  });

  it("streams a 185 MiB track to the cache writer in bounded ranges", async () => {
    const total = 194_250_960;
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      const match = rangeOf(init).match(/bytes=(\d+)-(\d+)/);
      if (!match) return new Response(null, { status: 416 });
      const start = Number(match[1]);
      const end = Math.min(Number(match[2]), total - 1);
      const bytes = new Uint8Array(end - start + 1);
      return new Response(bytes, {
        status: 206,
        headers: { "content-type": "video/mp4", "content-range": `bytes ${start}-${end}/${total}` },
      });
    });
    const chunks: number[] = [];
    let received = 0;
    for await (const chunk of readAudioChunks(SOURCE, { fetchImpl, maxBytes: 256 * 1024 * 1024 })) {
      // 并行窗口最多预取 3 块，不会整轨同时发起
      expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(chunks.length + 3);
      chunks.push(chunk.bytes.byteLength);
      received += chunk.bytes.byteLength;
    }
    expect(received).toBe(total);
    expect(fetchImpl).toHaveBeenCalledTimes(93);
    expect(chunks[0]).toBe(2 * 1024 * 1024);
    expect(chunks.at(-1)).toBe(total % (2 * 1024 * 1024));
  });

  it("cancels earlier slow requests as soon as a later chunk fails and preserves the cause", async () => {
    const ranged = rangedFetch(Array.from({ length: 20 }, () => 1));
    let cancelled = false;
    const fetchImpl = vi.fn<typeof fetch>(async (url, init) => {
      if (rangeOf(init) === "bytes=8-11") return new Response(null, { status: 502 });
      if (rangeOf(init) === "bytes=4-7") {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 100);
          init?.signal?.addEventListener("abort", () => {
            cancelled = true;
            clearTimeout(timer);
            reject(new DOMException("cancelled", "AbortError"));
          });
        });
      }
      return ranged(url, init);
    });
    await expect(collectAudio(SOURCE, { fetchImpl, chunkBytes: 4, attempts: 1 }))
      .rejects.toThrow("audio_chunk_failed:8:HTTP 502");
    expect(cancelled).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it("downloads remaining chunks with bounded concurrency and yields in order", async () => {
    const file = Array.from({ length: 40 }, (_, i) => i + 1);
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchImpl = vi.fn<typeof fetch>(async (_url, init) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      const match = rangeOf(init).match(/bytes=(\d+)-(\d+)/);
      const start = Number(match?.[1]);
      const end = Math.min(Number(match?.[2]), file.length - 1);
      return new Response(new Uint8Array(file.slice(start, end + 1)), {
        status: 206,
        headers: { "content-type": "audio/mp4", "content-range": `bytes ${start}-${end}/${file.length}` },
      });
    });
    const result = await collectAudio(SOURCE, { fetchImpl, chunkBytes: 4 });
    expect(await bytesOf(result.blob)).toEqual(file);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(3);
  });
});
