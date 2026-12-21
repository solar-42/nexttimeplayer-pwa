import { describe, expect, it, vi } from "vitest";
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
    pic: "http://i0.hdslb.com/bfs/archive/cover.jpg",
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
    const body = (await res.json()) as { bvid: string; pic: string; pages: Array<{ cid: string; part: string }> };
    expect(body.bvid).toBe("BV1Md4y1T7VW");
    expect(body.pic).toBe("https://i0.hdslb.com/bfs/archive/cover.jpg");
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

const AUDIO_HIGH = "https://upos.example.com/audio-30280.m4s?deadline=9999999999";
const AUDIO_LOW = "https://upos.example.com/audio-30232.m4s?deadline=9999999999";

function playurlRoute(
  urls: { high?: string; low?: string; highBackups?: string[]; lowBackups?: string[] } = {
    high: AUDIO_HIGH,
    low: AUDIO_LOW,
  },
  durl?: Array<{ url: string }>,
): Route {
  return {
    match: (url) => url.includes("/x/player/playurl"),
    handle: () =>
      Response.json({
        code: 0,
        data: {
          dash: {
            audio: [
              { id: 30216, baseUrl: "https://upos.example.com/audio-30216.m4s" },
              { id: 30280, baseUrl: urls.high, backupUrl: urls.highBackups ?? [] },
              { id: 30232, baseUrl: urls.low, backupUrl: urls.lowBackups ?? [] },
            ],
          },
          durl,
        },
      }),
  };
}

function audioRoute(url: string, status: number, body = new Uint8Array([1, 2, 3])): Route {
  return {
    match: (u) => u === url,
    handle: () =>
      new Response(body, {
        status,
        headers: {
          "content-range": "bytes 0-2/100",
          "accept-ranges": "bytes",
          "content-length": String(body.byteLength),
          "content-type": "audio/mp4",
          "set-cookie": "sid=secret",
        },
      }),
  };
}

const streamQuery = "/api/bili/stream?bvid=BV1Md4y1T7VW&cid=111&q=";

describe("bili stream", () => {
  it("passes through a ranged 206 with allowlisted headers only", async () => {
    const { fetch: upstream, calls } = routedFetch([playurlRoute(), audioRoute(AUDIO_HIGH, 206)]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}high`, { headers: { Range: "bytes=0-2" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 0-2/100");
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(res.headers.get("content-type")).toBe("audio/mp4");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    const audioCall = calls.find((c) => c.url === AUDIO_HIGH);
    const headers = audioCall?.init?.headers as Record<string, string>;
    expect(headers.Range).toBe("bytes=0-2");
    expect(headers.Referer).toBe("https://www.bilibili.com/");
  });

  it("maps q=low to the 30232 stream", async () => {
    const { fetch: upstream, calls } = routedFetch([playurlRoute(), audioRoute(AUDIO_LOW, 200)]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}low`);
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url === AUDIO_LOW)).toBe(true);
  });

  it("drops Range when full=1", async () => {
    const { fetch: upstream, calls } = routedFetch([playurlRoute(), audioRoute(AUDIO_HIGH, 200)]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}high&full=1`, { headers: { Range: "bytes=0-2" } });
    expect(res.status).toBe(200);
    const audioCall = calls.find((c) => c.url === AUDIO_HIGH);
    const headers = audioCall?.init?.headers as Record<string, string>;
    expect(headers.Range).toBeUndefined();
  });

  it("falls back to durl mp4 audio when dash is absent", async () => {
    const mp4 = "https://upos.example.com/legacy-video.mp4?deadline=9999999999";
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.includes("/x/player/playurl"),
        handle: () => Response.json({ code: 0, data: { durl: [{ url: mp4 }] } }),
      },
      audioRoute(mp4, 200),
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}high`);
    expect(res.status).toBe(200);
  });

  it("returns 415 for flv durl fallbacks", async () => {
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.includes("/x/player/playurl"),
        handle: () => Response.json({ code: 0, data: { durl: [{ url: "https://upos.example.com/v.flv?x=1" }] } }),
      },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}high`);
    expect(res.status).toBe(415);
    expect(((await res.json()) as { error: string }).error).toBe("flv_unsupported");
  });

  it("re-resolves once on 403 and retries with the fresh url", async () => {
    const fresh = "https://upos.example.com/audio-fresh.m4s?deadline=9999999999";
    let playurlCalls = 0;
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url) => url.includes("/x/player/playurl"),
        handle: () => {
          playurlCalls += 1;
          const url = playurlCalls === 1 ? AUDIO_HIGH : fresh;
          return Response.json({ code: 0, data: { dash: { audio: [{ id: 30280, baseUrl: url }] } } });
        },
      },
      audioRoute(AUDIO_HIGH, 403),
      audioRoute(fresh, 200),
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}high`);
    expect(res.status).toBe(200);
    expect(playurlCalls).toBe(2);
    expect(calls.some((c) => c.url === fresh)).toBe(true);
  });

  it("maps a second consecutive 403 to 502", async () => {
    const { fetch: upstream } = routedFetch([playurlRoute(), audioRoute(AUDIO_HIGH, 403)]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}high`);
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe("upstream_unavailable");
  });

  it("falls back to the backup cdn url when the primary fails", async () => {
    const bad = "https://upos-bad.example.com/audio-30280.m4s";
    const backup = "https://upos-good.example.com/audio-30280.m4s?deadline=9999999999";
    const { fetch: upstream, calls } = routedFetch([
      playurlRoute({ high: bad, low: AUDIO_LOW, highBackups: [backup] }),
      audioRoute(backup, 206),
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(`${streamQuery}high`, { headers: { Range: "bytes=0-2" } });
    expect(res.status).toBe(206);
    expect(calls.some((c) => c.url === backup)).toBe(true);
  });

  it("times out a stalled candidate and rotates to the next one", async () => {
    const stalled = "https://upos-stall.example.com/audio-30280.m4s";
    const backup = "https://upos-good.example.com/audio-30280b.m4s?deadline=9999999999";
    const { fetch: base } = routedFetch([
      playurlRoute({ high: stalled, low: AUDIO_LOW, highBackups: [backup] }),
      audioRoute(backup, 206),
    ]);
    const upstream = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("https://upos-stall.example.com/")) {
        return await new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        });
      }
      return base(input, init);
    }) as typeof fetch;
    const app = createApiApp({ fetchUpstream: upstream, audioTtfbMs: 25 });
    const res = await app.request(`${streamQuery}high`, { headers: { Range: "bytes=0-2" } });
    expect(res.status).toBe(206);
  });

  it("tries a failed host only once per request", async () => {
    const stalled1 = "https://upos-stall.example.com/a1.m4s";
    const stalled2 = "https://upos-stall.example.com/a2.m4s";
    const backup = "https://upos-good.example.com/a3.m4s?deadline=9999999999";
    const { fetch: base } = routedFetch([
      playurlRoute({ high: stalled1, low: AUDIO_LOW, highBackups: [stalled2, backup] }),
      audioRoute(backup, 206),
    ]);
    let stallCalls = 0;
    const upstream = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("https://upos-stall.example.com/")) {
        stallCalls += 1;
        return await new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        });
      }
      return base(input, init);
    }) as typeof fetch;
    const app = createApiApp({ fetchUpstream: upstream, audioTtfbMs: 25 });
    const res = await app.request(`${streamQuery}high`, { headers: { Range: "bytes=0-2" } });
    expect(res.status).toBe(206);
    expect(stallCalls).toBe(1);
  });

  it("rejects invalid parameters", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch });
    expect((await app.request("/api/bili/stream?bvid=xx&cid=1&q=high")).status).toBe(400);
    expect((await app.request("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=abc&q=high")).status).toBe(400);
    expect((await app.request("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=1&q=ultra")).status).toBe(400);
  });
});

function chunkResponse(start: number, bodyBytes: number[], total: number): Response {
  return new Response(new Uint8Array(bodyBytes), {
    status: 206,
    headers: {
      "content-range": `bytes ${start}-${start + bodyBytes.length - 1}/${total}`,
      "content-length": String(bodyBytes.length),
      "content-type": "audio/mp4",
    },
  });
}

function stalledChunkRoute(url: string): Route {
  return {
    match: (u) => u === url,
    handle: (_u, init) =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
          },
        }),
        { status: 206, headers: { "content-range": "bytes 0-4/12", "content-type": "audio/mp4" } },
      ),
  };
}

describe("bili stream chunk mode", () => {
  const chunkQuery = `${streamQuery}high&chunk=1`;

  it("rejects missing, unbounded, inverted or oversized ranges before touching upstream", async () => {
    const { fetch: upstream, calls } = routedFetch([playurlRoute(), audioRoute(AUDIO_HIGH, 206)]);
    const app = createApiApp({ fetchUpstream: upstream });
    expect((await app.request(chunkQuery)).status).toBe(400);
    expect((await app.request(chunkQuery, { headers: { Range: "bytes=0-" } })).status).toBe(400);
    expect((await app.request(chunkQuery, { headers: { Range: "bytes=5-2" } })).status).toBe(400);
    expect((await app.request(chunkQuery, { headers: { Range: "bytes=0-99999999" } })).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("buffers the final short chunk and reports the validated range", async () => {
    const route: Route = {
      match: (u) => u === AUDIO_HIGH,
      handle: () =>
        new Response(new Uint8Array([1, 2, 3, 4, 5]), {
          status: 206,
          headers: {
            "content-range": "bytes 0-4/5",
            "content-length": "5",
            "content-type": "audio/mp4",
            "set-cookie": "sid=secret",
          },
        }),
    };
    const { fetch: upstream, calls } = routedFetch([playurlRoute(), route]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(chunkQuery, { headers: { Range: "bytes=0-11" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 0-4/5");
    expect(res.headers.get("content-length")).toBe("5");
    expect(res.headers.get("content-type")).toBe("audio/mp4");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
    const audioCall = calls.find((c) => c.url === AUDIO_HIGH);
    expect((audioCall?.init?.headers as Record<string, string>).Range).toBe("bytes=0-11");
  });

  it("rotates to the next mirror when a mirror returns a short body", async () => {
    const backup = "https://upos-backup.example.com/short.m4s?deadline=9999999999";
    const short: Route = {
      match: (u) => u === AUDIO_HIGH,
      handle: () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 206,
          headers: { "content-range": "bytes 0-4/12", "content-type": "audio/mp4" },
        }),
    };
    const good: Route = { match: (u) => u === backup, handle: () => chunkResponse(0, [1, 2, 3, 4, 5], 12) };
    const { fetch: upstream } = routedFetch([
      playurlRoute({ high: AUDIO_HIGH, low: AUDIO_LOW, highBackups: [backup] }),
      short,
      good,
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(chunkQuery, { headers: { Range: "bytes=0-4" } });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 0-4/12");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4, 5]));
  });

  it("aborts a mirror whose chunk body stalls and rotates", async () => {
    const backup = "https://upos-backup.example.com/stall.m4s?deadline=9999999999";
    const good: Route = { match: (u) => u === backup, handle: () => chunkResponse(0, [9, 9, 9, 9, 9], 12) };
    const { fetch: upstream } = routedFetch([
      playurlRoute({ high: AUDIO_HIGH, low: AUDIO_LOW, highBackups: [backup] }),
      stalledChunkRoute(AUDIO_HIGH),
      good,
    ]);
    const app = createApiApp({ fetchUpstream: upstream, audioChunkMs: 25 });
    const res = await app.request(chunkQuery, { headers: { Range: "bytes=0-4" } });
    expect(res.status).toBe(206);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([9, 9, 9, 9, 9]));
  });

  it("re-resolves once when every chunk candidate is stale", async () => {
    const fresh = "https://upos.example.com/audio-fresh.m4s?deadline=9999999999";
    let playurlCalls = 0;
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.includes("/x/player/playurl"),
        handle: () => {
          playurlCalls += 1;
          const url = playurlCalls === 1 ? AUDIO_HIGH : fresh;
          return Response.json({ code: 0, data: { dash: { audio: [{ id: 30280, baseUrl: url }] } } });
        },
      },
      audioRoute(AUDIO_HIGH, 403),
      { match: (u) => u === fresh, handle: () => chunkResponse(0, [7, 7], 2) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(chunkQuery, { headers: { Range: "bytes=0-1" } });
    expect(res.status).toBe(206);
    expect(playurlCalls).toBe(2);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([7, 7]));
  });

  it("maps exhausted chunk candidates to 502", async () => {
    const { fetch: upstream } = routedFetch([playurlRoute(), audioRoute(AUDIO_HIGH, 500)]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(chunkQuery, { headers: { Range: "bytes=0-4" } });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe("upstream_unavailable");
  });

  it("does not switch quality tiers midway through one cached track", async () => {
    const { fetch: upstream, calls } = routedFetch([
      playurlRoute({ high: AUDIO_HIGH, low: AUDIO_LOW }),
      audioRoute(AUDIO_HIGH, 500),
      audioRoute(AUDIO_LOW, 206),
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(chunkQuery, { headers: { Range: "bytes=0-4" } });
    expect(res.status).toBe(502);
    expect(calls.some((call) => call.url === AUDIO_LOW)).toBe(false);
  });

  it("rejects a chunk response missing Content-Range", async () => {
    const route: Route = {
      match: (u) => u === AUDIO_HIGH,
      handle: () => new Response(new Uint8Array([1, 2, 3]), { status: 206, headers: { "content-type": "audio/mp4" } }),
    };
    const { fetch: upstream } = routedFetch([playurlRoute(), route]);
    const app = createApiApp({ fetchUpstream: upstream });
    expect((await app.request(chunkQuery, { headers: { Range: "bytes=0-4" } })).status).toBe(502);
  });
});

const wbiBody = JSON.stringify({
  code: 0,
  data: {
    subtitle: {
      subtitles: [
        { lan: "ai-zh", lan_doc: "中文（AI生成）", subtitle_url: "//i0.hdslb.com/bfs/subtitle/a.json" },
        { lan: "zh-CN", lan_doc: "中文（中国）", subtitle_url: "https://i0.hdslb.com/bfs/subtitle/b.json" },
      ],
    },
  },
});
const wbiRoute: Route = {
  match: (url) => url.includes("/x/player/wbi/v2"),
  handle: () => new Response(wbiBody, { headers: { "Content-Type": "application/json" } }),
};


describe("bili mirror hedging", () => {
  it("hedges to the backup mirror when the primary stalls, without waiting for its timeout", async () => {
    const stalled = "https://upos-stall.example.com/hedge.m4s";
    const backup = "https://upos-good.example.com/hedge.m4s?deadline=9999999999";
    const { fetch: base } = routedFetch([
      playurlRoute({ high: stalled, low: AUDIO_LOW, highBackups: [backup] }),
      audioRoute(backup, 206),
    ]);
    let primaryAborted = false;
    const upstream = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith("https://upos-stall.example.com/")) {
        return await new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => {
            primaryAborted = true;
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      }
      return base(input, init);
    }) as typeof fetch;
    const app = createApiApp({ fetchUpstream: upstream, audioTtfbMs: 60_000, audioHedgeMs: 10 });
    const started = Date.now();
    const res = await app.request(`${streamQuery}high`, { headers: { Range: "bytes=0-2" } });
    expect(res.status).toBe(206);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(primaryAborted).toBe(true);
  });

  it("hedges chunk downloads and cancels the stalled mirror", async () => {
    const backup = "https://upos-backup.example.com/hedge-chunk.m4s?deadline=9999999999";
    const good: Route = { match: (u) => u === backup, handle: () => chunkResponse(0, [9, 9, 9, 9, 9], 12) };
    const { fetch: upstream } = routedFetch([
      playurlRoute({ high: AUDIO_HIGH, low: AUDIO_LOW, highBackups: [backup] }),
      stalledChunkRoute(AUDIO_HIGH),
      good,
    ]);
    const app = createApiApp({ fetchUpstream: upstream, audioChunkMs: 60_000, audioHedgeMs: 10 });
    const res = await app.request(`${streamQuery}high&chunk=1`, { headers: { Range: "bytes=0-4" } });
    expect(res.status).toBe(206);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([9, 9, 9, 9, 9]));
  });
});

describe("bili HLS part edge cache", () => {
  it("serves a repeated part from cache without touching upstream again", async () => {
    const store = new Map<string, Response>();
    const edgeCache = {
      match: async (request: Request) => store.get(request.url)?.clone(),
      put: async (request: Request, response: Response) => {
        store.set(request.url, response);
      },
    };
    const fixture = indexedAudioFixture();
    const { fetch: upstream, calls } = routedFetch([playurlRoute(), {
      match: (url) => url === AUDIO_HIGH,
      handle: (_u, init) => {
        const range = (init?.headers as Record<string, string>).Range;
        const bounds = /^bytes=(\d+)-(\d+)$/.exec(range ?? "");
        if (!bounds) return new Response(null, { status: 416 });
        const start = Number(bounds[1]);
        const end = Math.min(Number(bounds[2]), fixture.length - 1);
        return chunkResponse(start, [...fixture.subarray(start, end + 1)], fixture.length);
      },
    }]);
    const app = createApiApp({ fetchUpstream: upstream, edgeCache });
    const part = `${streamQuery}high&hls=part&part=80-87&total=96&representation=dash-30280`;
    const first = await app.request(part);
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toContain("immutable");
    expect(await first.arrayBuffer()).toEqual(fixture.slice(80, 88).buffer);
    const callsAfterFirst = calls.length;
    const second = await app.request(part);
    expect(second.status).toBe(200);
    expect(await second.arrayBuffer()).toEqual(fixture.slice(80, 88).buffer);
    expect(calls.length).toBe(callsAfterFirst);
  });

  it("does not cache error responses", async () => {
    const store = new Map<string, Response>();
    let puts = 0;
    const edgeCache = {
      match: async (request: Request) => store.get(request.url)?.clone(),
      put: async (request: Request, response: Response) => {
        puts += 1;
        store.set(request.url, response);
      },
    };
    const { fetch: upstream } = routedFetch([playurlRoute(), audioRoute(AUDIO_HIGH, 500)]);
    const app = createApiApp({ fetchUpstream: upstream, edgeCache });
    const part = `${streamQuery}high&hls=part&part=80-87&total=96&representation=dash-30280`;
    expect((await app.request(part)).status).toBe(502);
    expect(puts).toBe(0);
  });
});

describe("bili subtitles", () => {
  it("forwards the cookie header and normalizes protocol-relative urls", async () => {
    const { fetch: upstream, calls } = routedFetch([wbiRoute]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request("/api/bili/subtitles?bvid=BV1Md4y1T7VW&cid=111", {
      headers: { "X-Bili-Cookie": "SESSDATA=abc123" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { subtitles: Array<{ lan: string; url: string }> };
    expect(body.subtitles).toHaveLength(2);
    expect(body.subtitles[0]?.url).toBe("https://i0.hdslb.com/bfs/subtitle/a.json");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Cookie).toBe("SESSDATA=abc123");
  });

  it("calls upstream without a cookie header when none is provided", async () => {
    const { fetch: upstream, calls } = routedFetch([wbiRoute]);
    const app = createApiApp({ fetchUpstream: upstream });
    await app.request("/api/bili/subtitles?bvid=BV1Md4y1T7VW&cid=111");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Cookie).toBeUndefined();
  });

  it("maps login-required (-101) to an empty track list", async () => {
    const { fetch: upstream } = routedFetch([
      { match: (url) => url.includes("/x/player/wbi/v2"), handle: () => new Response(JSON.stringify({ code: -101 })) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request("/api/bili/subtitles?bvid=BV1Md4y1T7VW&cid=111");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ subtitles: [] });
  });

  it("validates params and maps upstream failures", async () => {
    const { fetch: upstream } = routedFetch([
      { match: (url) => url.includes("/x/player/wbi/v2"), handle: () => new Response("boom", { status: 500 }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    expect((await app.request("/api/bili/subtitles?bvid=nope&cid=111")).status).toBe(400);
    expect((await app.request("/api/bili/subtitles?bvid=BV1Md4y1T7VW&cid=x")).status).toBe(400);
    expect((await app.request("/api/bili/subtitles?bvid=BV1Md4y1T7VW&cid=111")).status).toBe(502);
  });
});

const subtitleJson = JSON.stringify({
  body: [
    { from: 0, to: 3, content: "第一句", sid: 1 },
    { from: 3, to: 6, content: "第二句", sid: 2 },
  ],
});

describe("bili subtitle proxy", () => {
  it("proxies whitelisted hosts without forwarding cookies", async () => {
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url.startsWith("https://i0.hdslb.com/"), handle: () => new Response(subtitleJson) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const src = encodeURIComponent("https://i0.hdslb.com/bfs/subtitle/a.json?deadline=1");
    const res = await app.request(`/api/bili/subtitle?src=${src}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { body: Array<{ from: number; content: string }> };
    expect(body.body).toEqual([
      { from: 0, to: 3, content: "第一句" },
      { from: 3, to: 6, content: "第二句" },
    ]);
    const headers = calls[0]?.init?.headers as Record<string, string>;
    expect(headers.Cookie).toBeUndefined();
  });

  it("忽略入站 X-Bili-Cookie，不向上游转发 Cookie", async () => {
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url.startsWith("https://i0.hdslb.com/"), handle: () => new Response(subtitleJson) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const src = encodeURIComponent("https://i0.hdslb.com/bfs/subtitle/a.json");
    const res = await app.request(`/api/bili/subtitle?src=${src}`, {
      headers: { "X-Bili-Cookie": "SESSDATA=leak" },
    });
    expect(res.status).toBe(200);
    const upstreamCall = calls.find((c) => c.url.startsWith("https://i0.hdslb.com/"));
    const headers = upstreamCall?.init?.headers as Record<string, string>;
    expect(headers.Cookie).toBeUndefined();
    expect(headers["X-Bili-Cookie"]).toBeUndefined();
    expect(headers.Referer).toBe("https://www.bilibili.com/");
  });

  it("rejects missing src, bad urls and non-whitelisted hosts", async () => {
    const { fetch: upstream } = routedFetch([]);
    const app = createApiApp({ fetchUpstream: upstream });
    expect((await app.request("/api/bili/subtitle")).status).toBe(400);
    expect((await app.request(`/api/bili/subtitle?src=${encodeURIComponent("notaurl")}`)).status).toBe(400);
    const evil = encodeURIComponent("https://evil.com/a.json");
    expect((await app.request(`/api/bili/subtitle?src=${evil}`)).status).toBe(400);
    const lookalike = encodeURIComponent("https://hdslb.com.evil.com/a.json");
    expect((await app.request(`/api/bili/subtitle?src=${lookalike}`)).status).toBe(400);
  });

  it("maps upstream failures and malformed bodies to 502", async () => {
    const { fetch: upstream } = routedFetch([
      { match: (url) => url.includes("/500.json"), handle: () => new Response("boom", { status: 500 }) },
      { match: (url) => url.includes("/bad.json"), handle: () => new Response(JSON.stringify({ nope: 1 })) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const src500 = encodeURIComponent("https://i0.hdslb.com/500.json");
    expect((await app.request(`/api/bili/subtitle?src=${src500}`)).status).toBe(502);
    const srcBad = encodeURIComponent("https://i0.hdslb.com/bad.json");
    expect((await app.request(`/api/bili/subtitle?src=${srcBad}`)).status).toBe(502);
  });
});

describe("bili cover proxy", () => {
  const coverBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

  it("proxies whitelisted hdslb images over https without forwarding cookies", async () => {
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url) => url.startsWith("https://i0.hdslb.com/"),
        handle: () =>
          new Response(coverBytes, {
            headers: { "content-type": "image/jpeg", "content-length": String(coverBytes.byteLength) },
          }),
      },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const src = encodeURIComponent("http://i0.hdslb.com/bfs/archive/cover.jpg");
    const res = await app.request(`/api/bili/cover?src=${src}`, {
      headers: { "X-Bili-Cookie": "SESSDATA=leak" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe("public, max-age=604800");
    expect(res.headers.get("set-cookie")).toBeNull();
    const call = calls[0];
    expect(call?.url.startsWith("https://i0.hdslb.com/")).toBe(true);
    expect(call?.url.endsWith(".jpg@672w_378h_1c.webp")).toBe(true);
    const headers = call?.init?.headers as Record<string, string>;
    expect(headers.Cookie).toBeUndefined();
    expect(headers["X-Bili-Cookie"]).toBeUndefined();
    expect(headers.Referer).toBe("https://www.bilibili.com/");
  });

  it("falls back to the original image when the rendered variant fails", async () => {
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url) => url.startsWith("https://i0.hdslb.com/"),
        handle: (url) =>
          url.includes("@672w_378h_1c.webp")
            ? new Response("nope", { status: 404 })
            : new Response(coverBytes, { headers: { "content-type": "image/jpeg" } }),
      },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const src = encodeURIComponent("https://i0.hdslb.com/bfs/archive/cover.jpg");
    const res = await app.request(`/api/bili/cover?src=${src}`);
    expect(res.status).toBe(200);
    expect(calls.some((c) => c.url.includes("@672w_378h_1c.webp"))).toBe(true);
    expect(calls.some((c) => !c.url.includes("@672w_378h_1c.webp"))).toBe(true);
  });

  it("rejects missing, malformed and non-whitelisted src", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch });
    expect((await app.request("/api/bili/cover")).status).toBe(400);
    expect((await app.request(`/api/bili/cover?src=${encodeURIComponent("notaurl")}`)).status).toBe(400);
    const evil = encodeURIComponent("https://evil.com/a.jpg");
    expect((await app.request(`/api/bili/cover?src=${evil}`)).status).toBe(400);
    const lookalike = encodeURIComponent("https://hdslb.com.evil.com/a.jpg");
    expect((await app.request(`/api/bili/cover?src=${lookalike}`)).status).toBe(400);
  });

  it("rejects non-image responses and oversized payloads", async () => {
    const { fetch: upstream } = routedFetch([
      { match: (url) => url.includes("/html"), handle: () => new Response("<html/>", { headers: { "content-type": "text/html" } }) },
      {
        match: (url) => url.includes("/huge"),
        handle: () =>
          new Response("x", {
            headers: { "content-type": "image/jpeg", "content-length": String(9 * 1024 * 1024) },
          }),
      },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const html = encodeURIComponent("https://i0.hdslb.com/bfs/archive/html");
    expect((await app.request(`/api/bili/cover?src=${html}`)).status).toBe(502);
    const huge = encodeURIComponent("https://i0.hdslb.com/bfs/archive/huge.jpg");
    expect((await app.request(`/api/bili/cover?src=${huge}`)).status).toBe(502);
  });

  it("maps upstream failures to 502", async () => {
    const { fetch: upstream } = routedFetch([
      { match: (url) => url.startsWith("https://i0.hdslb.com/"), handle: () => new Response("boom", { status: 500 }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const src = encodeURIComponent("https://i0.hdslb.com/bfs/archive/cover.jpg");
    const res = await app.request(`/api/bili/cover?src=${src}`);
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe("upstream_unavailable");
  });
});

describe("bili relay routing", () => {
  const relayEnv = { BILI_RELAY_BASE: "https://relay.example", BILI_RELAY_KEY: "k123" };
  const isRelayCall = (url: string) => url.startsWith("https://relay.example/__fetch?url=");
  const decoded = (url: string) => decodeURIComponent(url);

  const relayViewRoute: Route = {
    match: (url) => isRelayCall(url) && decoded(url).includes("/x/web-interface/view"),
    handle: () => new Response(viewBody, { headers: { "Content-Type": "application/json" } }),
  };

  it("routes view and playurl through the relay with the key header, while audio stays direct", async () => {
    const relayPlayurlRoute: Route = {
      match: (url) => isRelayCall(url) && decoded(url).includes("/x/player/playurl"),
      handle: () =>
        Response.json({ code: 0, data: { dash: { audio: [{ id: 30280, baseUrl: AUDIO_HIGH }] } } }),
    };
    const { fetch: upstream, calls } = routedFetch([relayViewRoute, relayPlayurlRoute, audioRoute(AUDIO_HIGH, 206)]);
    const app = createApiApp({ fetchUpstream: upstream });

    const res = await app.request("/api/bili/resolve?bvid=BV1Md4y1T7VW", undefined, relayEnv);
    expect(res.status).toBe(200);
    const viewCall = calls.find((c) => isRelayCall(c.url) && decoded(c.url).includes("/x/web-interface/view"));
    expect(new Headers(viewCall?.init?.headers).get("x-relay-key")).toBe("k123");
    expect(decoded(viewCall?.url ?? "")).toContain("https://api.bilibili.com/x/web-interface/view?bvid=BV1Md4y1T7VW");

    const stream = await app.request(`${streamQuery}high`, { headers: { Range: "bytes=0-2" } }, relayEnv);
    expect(stream.status).toBe(206);
    expect(calls.some((c) => isRelayCall(c.url) && decoded(c.url).includes("/x/player/playurl"))).toBe(true);
    const audioCall = calls.find((c) => c.url === AUDIO_HIGH);
    expect(audioCall).toBeDefined();
    expect(new Headers(audioCall?.init?.headers).get("x-relay-key")).toBeNull();
  });

  it("sends the cookie only on the wbi relay call, never on the subtitle body proxy", async () => {
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url) => isRelayCall(url) && decoded(url).includes("/x/player/wbi/v2"),
        handle: () => new Response(wbiBody, { headers: { "Content-Type": "application/json" } }),
      },
      {
        match: (url) => isRelayCall(url) && decoded(url).includes("i0.hdslb.com"),
        handle: () => new Response(subtitleJson),
      },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request("/api/bili/subtitles?bvid=BV1Md4y1T7VW&cid=111", {
      headers: { "X-Bili-Cookie": "SESSDATA=abc123" },
    }, relayEnv);
    expect(res.status).toBe(200);
    const wbiCall = calls[0];
    const wbiHeaders = new Headers(wbiCall?.init?.headers);
    expect(wbiHeaders.get("x-relay-key")).toBe("k123");
    expect(wbiHeaders.get("cookie")).toBe("SESSDATA=abc123");

    const src = encodeURIComponent("https://i0.hdslb.com/bfs/subtitle/a.json");
    const bodyRes = await app.request(`/api/bili/subtitle?src=${src}`, undefined, relayEnv);
    expect(bodyRes.status).toBe(200);
    const hdslbCall = calls.find((c) => isRelayCall(c.url) && decoded(c.url).includes("i0.hdslb.com"));
    expect(hdslbCall).toBeDefined();
    expect(new Headers(hdslbCall?.init?.headers).get("cookie")).toBeNull();
  });

  it("resolves b23 links through the relay final-url header", async () => {
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => isRelayCall(url) && decoded(url).includes("b23.tv"),
        handle: () =>
          new Response("", {
            status: 200,
            headers: { "x-relay-final-url": "https://www.bilibili.com/video/BV1Md4y1T7VW?share_source=copy" },
          }),
      },
      relayViewRoute,
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const target = encodeURIComponent("https://b23.tv/abcdefg");
    const res = await app.request(`/api/bili/resolve?url=${target}`, undefined, relayEnv);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { bvid: string }).bvid).toBe("BV1Md4y1T7VW");
  });

  it("maps relay failures to upstream errors", async () => {
    const { fetch: upstream } = routedFetch([
      { match: (url) => isRelayCall(url), handle: () => Response.json({ error: "unauthorized" }, { status: 401 }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request("/api/bili/resolve?bvid=BV1Md4y1T7VW", undefined, relayEnv);
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe("upstream_unavailable");
  });
});

function indexedAudioFixture(): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(96);
  const view = new DataView(bytes.buffer);
  const box = (start: number, size: number, name: string): void => {
    view.setUint32(start, size);
    bytes.set(new TextEncoder().encode(name), start + 4);
  };
  box(0, 8, "ftyp");
  box(8, 8, "moov");
  box(16, 64, "sidx");
  view.setUint8(24, 1);
  view.setUint32(32, 48_000);
  view.setUint16(54, 2);
  view.setUint32(56, 8);
  view.setUint32(60, 240_640);
  view.setUint32(68, 8);
  view.setUint32(72, 120_320);
  box(80, 8, "moof");
  box(88, 8, "moof");
  return bytes;
}

describe("bili native HLS", () => {
  const query = `${streamQuery}high&hls=1`;
  function setup(fixture = indexedAudioFixture()) {
    const { fetch: upstream, calls } = routedFetch([playurlRoute(), {
      match: (url) => url === AUDIO_HIGH,
      handle: (_u, init) => {
        const range = (init?.headers as Record<string, string>).Range;
        const bounds = /^bytes=(\d+)-(\d+)$/.exec(range ?? "");
        if (!bounds) return new Response(null, { status: 416 });
        const start = Number(bounds[1]);
        const end = Math.min(Number(bounds[2]), fixture.length - 1);
        return chunkResponse(start, [...fixture.subarray(start, end + 1)], fixture.length);
      },
    }]);
    return { app: createApiApp({ fetchUpstream: upstream }), calls };
  }

  it("reuses the warmed playlist only within its TTL and quality", async () => {
    const { app, calls } = setup();
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000);
    try {
      const manifest = await (await app.request(query)).text();
      expect(manifest).toContain("#EXTM3U");
      expect(await (await app.request(query)).text()).toBe(manifest);
      expect(calls.filter((c) => c.url === AUDIO_HIGH)).toHaveLength(1);
      await app.request(query.replace("q=high", "q=low"));
      expect(calls.some((c) => c.url === AUDIO_LOW)).toBe(true);
      clock.mockReturnValue(302_000);
      await app.request(query);
      expect(calls.filter((c) => c.url === AUDIO_HIGH)).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("builds a VOD playlist from the index and serves each part with a small bounded upstream range", async () => {
    const { app, calls } = setup();
    const response = await app.request(query, { headers: { Range: "bytes=0-1" } });
    expect(response.headers.get("content-type")).toContain("application/vnd.apple.mpegurl");
    expect(response.status).toBe(200);
    const manifest = await response.text();
    expect(manifest).toContain("#EXT-X-PLAYLIST-TYPE:VOD");
    expect(manifest).toContain("#EXT-X-TARGETDURATION:6");
    expect(manifest).toContain("#EXTINF:5.013333,");
    expect(manifest).toContain("#EXTINF:2.506667,");
    expect(manifest).toContain("#EXT-X-ENDLIST");
    const init = manifest.match(/#EXT-X-MAP:URI="([^"]+)"/)?.[1];
    const segment = manifest.split("\n").find((line) => line.startsWith("/api/"));
    expect(init).toBeDefined();
    expect(segment).toBeDefined();
    const initResponse = await app.request(init!);
    expect(initResponse.status).toBe(200);
    expect(await initResponse.arrayBuffer()).toEqual(indexedAudioFixture().slice(0, 16).buffer);
    const segmentResponse = await app.request(segment!);
    expect(segmentResponse.status).toBe(200);
    expect(segmentResponse.headers.get("content-range")).toBeNull();
    expect(await segmentResponse.arrayBuffer()).toEqual(indexedAudioFixture().slice(80, 88).buffer);
    expect(calls.filter((c) => c.url === AUDIO_HIGH).map((c) => (c.init?.headers as Record<string, string>).Range))
      .toEqual(["bytes=0-65535", "bytes=0-15", "bytes=80-87"]);
  });

  it("rejects an index whose ranges exceed the track and never returns a partial playlist", async () => {
    const fixture = indexedAudioFixture();
    new DataView(fixture.buffer).setUint32(56, 100);
    const { app } = setup(fixture);
    expect((await app.request(query)).status).toBe(415);
  });

  it("rejects a part when its expected total no longer matches upstream", async () => {
    const { app } = setup();
    const part = `${streamQuery}high&hls=part&part=80-87&total=97&representation=dash-30280`;
    expect((await app.request(part)).status).toBe(502);
  });

  it("retries with a larger probe when the index sits beyond 64KB", async () => {
    // ftyp + 大 free box 把 moov/sidx 推到 64KB 之后、256KB 之内
    const pad = 70_000;
    const total = 16 + pad + 8 + 64 + 16;
    const bytes = new Uint8Array(total);
    const view = new DataView(bytes.buffer);
    const box = (start: number, size: number, name: string): void => {
      view.setUint32(start, size);
      bytes.set(new TextEncoder().encode(name), start + 4);
    };
    box(0, 16, "ftyp");
    box(16, pad, "free");
    const moovAt = 16 + pad;
    box(moovAt, 8, "moov");
    const sidxAt = moovAt + 8;
    box(sidxAt, 64, "sidx");
    view.setUint8(sidxAt + 8, 1);
    view.setUint32(sidxAt + 16, 48_000);
    view.setUint16(sidxAt + 38, 2);
    view.setUint32(sidxAt + 40, 8);
    view.setUint32(sidxAt + 44, 240_640);
    view.setUint32(sidxAt + 52, 8);
    view.setUint32(sidxAt + 56, 120_320);
    box(sidxAt + 64, 8, "moof");
    box(sidxAt + 72, 8, "moof");
    const { app, calls } = setup(bytes);
    const response = await app.request(query);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("#EXT-X-ENDLIST");
    expect(calls.filter((c) => c.url === AUDIO_HIGH).map((c) => (c.init?.headers as Record<string, string>).Range))
      .toEqual(["bytes=0-65535", `bytes=0-${Math.min(262_144, total) - 1}`]);
  });
});
