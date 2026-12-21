import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prewarmTrack, resetPrewarmForTest } from "../lib/prewarm";

describe("prewarmTrack", () => {
  beforeEach(() => {
    resetPrewarmForTest();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches the stream head once and dedupes repeats within the TTL", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(new Uint8Array([1]), { status: 206 }));
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl, now: () => 1_000 });
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl, now: () => 2_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]?.[0]).toContain("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=high");
    // TTL 过后允许再次预热（服务端 playurl 缓存也已过期）
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl, now: () => 1_000 + 6 * 60 * 1000 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("skips prewarm when saveData is on", () => {
    vi.stubGlobal("navigator", { onLine: true, userAgent: "test", connection: { saveData: true } });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("allows retry after an HTTP error", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 502 }));
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl });
    await Promise.resolve();
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("allows retry after a failed prewarm", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("network down"))
      .mockResolvedValue(new Response(null, { status: 200 }));
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl, now: () => 1_000 });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    prewarmTrack("BV1Md4y1T7VW", "111", "high", { fetchImpl, now: () => 2_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
