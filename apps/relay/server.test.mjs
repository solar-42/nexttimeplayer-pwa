import { describe, expect, it } from "vitest";
import { authorized, fetchThrough, isAllowedTarget } from "./server.mjs";

describe("relay auth", () => {
  it("accepts the exact key and rejects everything else", () => {
    expect(authorized("s3cret", "s3cret")).toBe(true);
    expect(authorized("wrong", "s3cret")).toBe(false);
    expect(authorized("s3cret-longer", "s3cret")).toBe(false);
    expect(authorized(undefined, "s3cret")).toBe(false);
    expect(authorized("", "s3cret")).toBe(false);
    expect(authorized("s3cret", "")).toBe(false);
  });
});

describe("relay allowlist", () => {
  it("allows only https bilibili metadata hosts", () => {
    expect(isAllowedTarget(new URL("https://api.bilibili.com/x/web-interface/view"))).toBe(true);
    expect(isAllowedTarget(new URL("https://i0.hdslb.com/bfs/subtitle/a.json"))).toBe(true);
    expect(isAllowedTarget(new URL("https://b23.tv/abc"))).toBe(true);
    expect(isAllowedTarget(new URL("http://api.bilibili.com/x"))).toBe(false);
    expect(isAllowedTarget(new URL("https://evil.com/x"))).toBe(false);
    expect(isAllowedTarget(new URL("https://hdslb.com.evil.com/x"))).toBe(false);
  });
});

describe("relay fetchThrough", () => {
  it("follows an allowed redirect and only sends the cookie to api.bilibili.com", async () => {
    const calls = [];
    const fakeFetch = async (url, init) => {
      calls.push({ url: url.toString(), headers: init.headers });
      if (url.toString().startsWith("https://b23.tv/")) {
        return new Response("", { status: 302, headers: { location: "https://www.bilibili.com/video/BV1Md4y1T7VW" } });
      }
      return new Response("ok", { status: 200 });
    };
    const { response } = await fetchThrough(new URL("https://api.bilibili.com/x/player/wbi/v2"), {
      cookie: "SESSDATA=abc",
      fetchImpl: fakeFetch,
    });
    expect(response.status).toBe(200);
    expect(calls[0].headers.Cookie).toBe("SESSDATA=abc");

    calls.length = 0;
    const hop = await fetchThrough(new URL("https://b23.tv/abc"), { cookie: "SESSDATA=abc", fetchImpl: fakeFetch });
    expect(hop.finalUrl.toString()).toBe("https://www.bilibili.com/video/BV1Md4y1T7VW");
    expect(calls[0].headers.Cookie).toBeUndefined();
    expect(calls[1].headers.Cookie).toBeUndefined();
  });

  it("rejects redirects that leave the allowlist", async () => {
    const fakeFetch = async () =>
      new Response("", { status: 302, headers: { location: "https://evil.com/steal" } });
    await expect(fetchThrough(new URL("https://b23.tv/abc"), { fetchImpl: fakeFetch })).rejects.toThrow(
      "host_not_allowed",
    );
  });

  it("stops after too many redirects", async () => {
    let n = 0;
    const fakeFetch = async () =>
      new Response("", { status: 302, headers: { location: `https://b23.tv/hop${++n}` } });
    await expect(fetchThrough(new URL("https://b23.tv/abc"), { fetchImpl: fakeFetch })).rejects.toThrow(
      "too_many_redirects",
    );
  });
});
