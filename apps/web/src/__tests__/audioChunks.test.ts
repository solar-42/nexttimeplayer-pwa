import { describe, expect, it, vi } from "vitest";
import { chunkStreamUrl, fetchAudioBlob } from "../lib/audioChunks";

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

describe("chunkStreamUrl", () => {
  it("builds the chunk endpoint with the requested quality", () => {
    expect(chunkStreamUrl(SOURCE)).toBe("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=high&chunk=1");
    expect(chunkStreamUrl({ ...SOURCE, quality: "low" })).toBe(
      "/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=low&chunk=1",
    );
  });
});

describe("fetchAudioBlob", () => {
  it("assembles sequential ranged chunks into one blob with progress and total", async () => {
    const fetchImpl = rangedFetch(FILE, 5);
    const progress: Array<[number, number | null]> = [];
    const result = await fetchAudioBlob(SOURCE, {
      fetchImpl,
      onProgress: (received, total) => progress.push([received, total]),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const ranges = fetchImpl.mock.calls.map((call) => (call[1]?.headers as Record<string, string>).Range);
    expect(ranges).toEqual(["bytes=0-2097151", "bytes=5-2097156", "bytes=10-2097161"]);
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
      if (range === "bytes=5-2097156" && failures === 0) {
        failures += 1;
        throw new TypeError("network down");
      }
      return success(url, init);
    });
    const result = await fetchAudioBlob(SOURCE, { fetchImpl, retryDelayMs: 1 });
    expect(failures).toBe(1);
    expect(result.bytes).toBe(12);
    expect(await bytesOf(result.blob)).toEqual(FILE);
  });

  it("accepts a plain 200 stream as the whole track when the cdn ignores ranges", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(new Uint8Array(FILE), {
          status: 200,
          headers: { "content-type": "audio/mp4", "content-length": String(FILE.length) },
        }),
    );
    const result = await fetchAudioBlob(SOURCE, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.bytes).toBe(12);
    expect(result.totalBytes).toBe(12);
    expect(await bytesOf(result.blob)).toEqual(FILE);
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
    const result = await fetchAudioBlob(SOURCE, { fetchImpl, retryDelayMs: 1 });
    expect(calls).toBe(4);
    expect(result.bytes).toBe(12);
    expect(await bytesOf(result.blob)).toEqual(FILE);
  });

  it("treats a short chunk as the final one when the total is unknown", async () => {
    const fetchImpl = vi.fn<typeof fetch>(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 206,
          headers: { "content-type": "audio/mp4", "content-range": "bytes 0-2/*" },
        }),
    );
    const result = await fetchAudioBlob(SOURCE, { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.bytes).toBe(3);
    expect(result.totalBytes).toBeNull();
    expect(await bytesOf(result.blob)).toEqual([1, 2, 3]);
  });

  it("rejects immediately when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 206 }));
    await expect(fetchAudioBlob(SOURCE, { fetchImpl, signal: controller.signal })).rejects.toMatchObject({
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
    const pending = fetchAudioBlob(SOURCE, { fetchImpl, signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("fails after exhausting the per-chunk attempts", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("boom", { status: 502 }));
    await expect(fetchAudioBlob(SOURCE, { fetchImpl, attempts: 2, retryDelayMs: 1 })).rejects.toThrow(
      "audio_chunk_failed:0",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("throws audio_too_large when the declared total exceeds the cap", async () => {
    const fetchImpl = rangedFetch(FILE, 5);
    await expect(fetchAudioBlob(SOURCE, { fetchImpl, maxBytes: 5 })).rejects.toThrow("audio_too_large");
  });
});
