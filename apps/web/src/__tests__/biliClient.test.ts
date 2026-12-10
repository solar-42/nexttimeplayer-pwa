import { afterEach, describe, expect, it, vi } from "vitest";
import { biliApi, isBilibiliUrl } from "../lib/bili";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isBilibiliUrl", () => {
  it("accepts bilibili.com and b23.tv hosts", () => {
    expect(isBilibiliUrl("https://www.bilibili.com/video/BV1Md4y1T7VW/")).toBe(true);
    expect(isBilibiliUrl("https://b23.tv/abcdefg")).toBe(true);
    expect(isBilibiliUrl("https://space.bilibili.com/123")).toBe(true);
  });

  it("rejects lookalikes and non-URLs", () => {
    expect(isBilibiliUrl("https://evil-bilibili.com.example.com/watch")).toBe(false);
    expect(isBilibiliUrl("https://youtube.com/watch?v=1")).toBe(false);
    expect(isBilibiliUrl("not a url")).toBe(false);
  });
});

describe("biliApi.resolve", () => {
  const payload = {
    bvid: "BV1Md4y1T7VW",
    title: "长春站巡演全场",
    desc: "",
    duration: 3600,
    pages: [{ cid: "111", page: 1, part: "完整版", duration: 3600 }],
  };

  it("sends a bvid query for bare BV ids", async () => {
    const fetchMock = vi.fn(async () => Response.json(payload));
    vi.stubGlobal("fetch", fetchMock);
    const resolved = await biliApi.resolve("BV1Md4y1T7VW");
    expect(resolved.pages[0]?.cid).toBe("111");
    expect(fetchMock).toHaveBeenCalledWith("/api/bili/resolve?bvid=BV1Md4y1T7VW", expect.anything());
  });

  it("encodes full urls into the url query", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(payload));
    vi.stubGlobal("fetch", fetchMock);
    await biliApi.resolve("https://www.bilibili.com/video/BV1Md4y1T7VW/?p=2");
    const called = String(fetchMock.mock.calls[0]?.[0]);
    expect(called).toContain("url=https%3A%2F%2Fwww.bilibili.com");
  });

  it("throws on non-ok responses", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 502 })));
    await expect(biliApi.resolve("BV1Md4y1T7VW")).rejects.toThrow("HTTP 502");
  });

  it("bounds the resolve request with an abort timeout signal", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(payload));
    vi.stubGlobal("fetch", fetchMock);
    await biliApi.resolve("BV1Md4y1T7VW");
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});

describe("biliApi.streamUrl", () => {
  it("builds the stream route with quality", () => {
    expect(biliApi.streamUrl("BV1Md4y1T7VW", "111", "high")).toBe(
      "/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=high",
    );
  });
});

describe("biliApi.subtitles / subtitle", () => {
  it("sends the cookie header only when a cookie is configured", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ subtitles: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await biliApi.subtitles("BV1Md4y1T7VW", "111", null);
    expect((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).toEqual({ Accept: "application/json" });
    await biliApi.subtitles("BV1Md4y1T7VW", "111", "SESSDATA=abc");
    expect((fetchMock.mock.calls[1]?.[1] as RequestInit).headers).toMatchObject({ "X-Bili-Cookie": "SESSDATA=abc" });
    await biliApi.subtitles("BV1Md4y1T7VW", "111", "");
    expect((fetchMock.mock.calls[2]?.[1] as RequestInit).headers).toEqual({ Accept: "application/json" });
  });

  it("throws on non-ok subtitle-list responses", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("boom", { status: 502 })));
    await expect(biliApi.subtitles("BV1Md4y1T7VW", "111", null)).rejects.toThrow("HTTP 502");
  });

  it("encodes the subtitle src and parses the body", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ body: [{ from: 0, to: 1, content: "词" }] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const body = await biliApi.subtitle("https://i0.hdslb.com/bfs/subtitle/a.json");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/bili/subtitle?src=${encodeURIComponent("https://i0.hdslb.com/bfs/subtitle/a.json")}`,
    );
    expect(body.body[0]?.content).toBe("词");
  });
});
