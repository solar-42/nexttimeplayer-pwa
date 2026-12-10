import { describe, expect, it } from "vitest";
import { createApiApp } from "../catalog";

type Route = {
  match: (url: string) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((r) => r.match(url));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const viewBody = JSON.stringify({
  code: 0,
  data: {
    bvid: "BV1Md4y1T7VW",
    title: "长春站巡演全场",
    desc: "秋酿 云烟成雨",
    duration: 3600,
    pages: [{ cid: 111, page: 1, part: "完整版", duration: 3600 }],
  },
});

const viewRoute: Route = {
  match: (url) => url.includes("/x/web-interface/view"),
  handle: () => new Response(viewBody, { headers: { "Content-Type": "application/json" } }),
};

describe("bili resolve", () => {
  it("resolves a bvid via the view API and maps pages", async () => {
    const { fetch: upstream } = routedFetch([viewRoute]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request("/api/bili/resolve?bvid=BV1Md4y1T7VW");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { bvid: string; pages: Array<{ cid: string; part: string }> };
    expect(body.bvid).toBe("BV1Md4y1T7VW");
    expect(body.pages[0]?.cid).toBe("111");
    expect(body.pages[0]?.part).toBe("完整版");
  });

  it("accepts a full bilibili url and extracts the bvid", async () => {
    const { fetch: upstream } = routedFetch([viewRoute]);
    const app = createApiApp({ fetchUpstream: upstream });
    const target = encodeURIComponent("https://www.bilibili.com/video/BV1Md4y1T7VW/?p=2");
    const res = await app.request(`/api/bili/resolve?url=${target}`);
    expect(res.status).toBe(200);
  });

  it("follows a b23.tv short link redirect", async () => {
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.startsWith("https://b23.tv/"),
        handle: () => {
          const res = new Response("", { status: 200 });
          Object.defineProperty(res, "url", { value: "https://www.bilibili.com/video/BV1Md4y1T7VW?share_source=copy" });
          return res;
        },
      },
      viewRoute,
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const target = encodeURIComponent("https://b23.tv/abcdefg");
    const res = await app.request(`/api/bili/resolve?url=${target}`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { bvid: string }).bvid).toBe("BV1Md4y1T7VW");
  });

  it("caches a resolve for repeated calls", async () => {
    const { fetch: upstream, calls } = routedFetch([viewRoute]);
    const app = createApiApp({ fetchUpstream: upstream });
    await app.request("/api/bili/resolve?bvid=BV1Md4y1T7VW");
    await app.request("/api/bili/resolve?bvid=BV1Md4y1T7VW");
    expect(calls.filter((c) => c.url.includes("/x/web-interface/view")).length).toBe(1);
  });

  it("rejects invalid params", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([viewRoute]).fetch });
    expect((await app.request("/api/bili/resolve?bvid=BVbad")).status).toBe(400);
    expect((await app.request(`/api/bili/resolve?url=${encodeURIComponent("https://example.com/watch")}`)).status).toBe(400);
    expect((await app.request("/api/bili/resolve")).status).toBe(400);
  });

  it("maps upstream errors to 502", async () => {
    const app = createApiApp({
      fetchUpstream: routedFetch([
        { match: (url) => url.includes("/x/web-interface/view"), handle: () => Response.json({ code: -400, message: "bad" }) },
      ]).fetch,
    });
    const res = await app.request("/api/bili/resolve?bvid=BV1Md4y1T7VW");
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe("upstream_unavailable");
  });
});
