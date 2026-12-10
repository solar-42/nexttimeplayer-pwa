import { beforeEach, describe, expect, it } from "vitest";
import { createApiApp } from "../catalog";
import type { ApiEnv, RateLimitKV } from "../env";
import { resetGhAppTokenCache } from "../ghApp";

// 测试专用 RSA 私钥（与 ghApp.test.ts 同一把，2048 位，仅测试用）
const PKCS1_KEY = `-----BEGIN RSA PRIVATE KEY-----
MIIEogIBAAKCAQEApevjHOhNUwT17wvzpVsmEN5475NQRgnwQfcngqBMpFpFize9
HJc99/IGEyku7xsTB/2tPqmCBdnKWmzgY1bOQfS4gGkxQejbmKaxUwNe2r2U4faB
gbsSVG2sVfnurM1f0Xisip7uAphOdFXJvFbLuY3sqVA5BI2OiiRnyGgSNVZm8BFo
O0YHq+8o7MQF3t4Dx00y579ZtWUVUwoUc7gBiEpSAdjhi2bwFQaX2GvVrn+raPW4
umy37ZBLoVgFKdMLGR/INhM5Sj5vHPUfrjSKQOqbzIH4zLLBEP9qgulsMUO0xN93
V/IkZVjNnqcehlQ1A1nkFHjg+5SEqknSPwy6zwIDAQABAoIBAAIfWpmTXFjrwtqR
ZFYmlf3WbYrKjYQX2SjVdBSkKqmlNYHUDWlfCp/k4WUhlq2F/yPbQ5gUq/e3qb3U
gJpTxfIJG2E4M4Bm7bGe6p66pQPAQvnj1ZtV02hRjPVn5F7ms4tSM2S5JwlYhTHQ
uQHOl5wZOSYI2dtIlTrp+9YfC953BCalB4AjRkV0TJi1wy4Z/kzMYm7+rd/2hR/c
8IAbd9Z/9BQr4+L+Fi9zjpW1jex4J4jw+wJusVUwsLvxA6BMQeB3SWRxVsXYKhW6
2Qampw/paK446qzb/ozIk5yHa3PNwVrZfCT/zINs0HD/MnLzJxenK29fANg4WW8o
VBVqG+ECgYEA1amWapz+DpavlLk4NhYIYAoV1dMmMddYnRNbGFl03v4fabMfQIte
D//eyEA2g85INtYB1Mu90/Bb5SxQY56+skQWqnIEmus1WkmHwmSlZ8f/sm+lJURI
V77KmD6NISJqJJqnB+vhNf5f5iGbhba6w0UlXqnXV/tvLoCucQ1l/pUCgYEAxsyM
8dZ7eNMUj7nUxcRhet3Oe3Jho0nYnxw0zScPorF2EKYaiUWOqKXnPjcrOrJ15C5Z
gCs8SlavrmazaWMqrL9E5wb6Kl413X+Cb96sW3TScg+2HNoVczbiAHzqIUNcxBI3
vIxqbM6a5NoOo93pSs5TxEykxjzs3FAC2/SgztMCgYA/60oafvjqOF4yqe6ND65V
vO6nV1G322qhIyc/c5OpGnEfV/zjfE4ZjzyAv+UPLWkhLojBtmoFu4RiXQ13oAgA
oKn/N7j096SwbAr3NtDc6VIveYL4USMrTOKjBSOHZBpI9RM/JWvskTrzR96U9AOP
Y2I4narUoV2zlb+aBp4auQKBgCzerlFHX8b9nX5zKxsYIAhjV991CaSZXlNLQn+r
eVP3SfaoBwVEtdZK286nFRLChOljrL/JAmqk9jIe7A+1WkRzR1H9uSkm6nF7/izR
zYU28OjdsvUAJCdFE+2YRCAN3DpFAl+EMeEtILjWnsdNpwJDX5TG18oGpk9zn7GV
nVYRAoGActBnCvDiSeAzR9W6tVoi3iAyYAkHePqAadlpAGDexkR8dl5XaQP8J413
5aNpPwHrC+bfMOkA5VZs1PDg35hPqb74/sekpU+Iub6itYops3a7ry1WV2vp1OYH
ejQK4jRJ6sImFUukurdiTgLzw8PHfj1QudueY4rmjnBzbMEYjNA=
-----END RSA PRIVATE KEY-----`;

const APP_ENV: ApiEnv = { GITHUB_APP_ID: "123456", GITHUB_APP_PRIVATE_KEY: PKCS1_KEY };

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE_ID = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-12-11T00:00:00Z";
const CLOCK = Date.parse(NOW);

const CURRENT_RECORD = {
  schemaVersion: 2,
  id: EVENT_ID,
  kind: "event",
  revision: 5,
  updatedAt: "2026-01-01T00:00:00.000Z",
  sources: [{ sourceId: "33333333-3333-4333-8333-333333333333", locator: "sheet=123", fields: ["/data"] }],
  data: {
    title: "长春站巡演",
    artistIds: ["44444444-4444-4444-8444-444444444444"],
    performanceType: "livehouse",
    originalType: "original",
    status: "confirmed",
    time: { date: "2026-03-01", startsAt: "19:30", timeZone: "Asia/Shanghai" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "示例场馆", address: null },
    setlistStatus: "draft",
    setlist: [],
    links: [],
  },
};

const AFTER_RECORD = {
  ...CURRENT_RECORD,
  revision: 6,
  updatedAt: NOW,
  sources: [
    ...CURRENT_RECORD.sources,
    { sourceId: SOURCE_ID, locator: "来源：巡演群公告截图", fields: ["/data/location/city"] },
  ],
  data: { ...CURRENT_RECORD.data, location: { ...CURRENT_RECORD.data.location, city: "上海" } },
};

const SOURCE_RECORD = {
  schemaVersion: 1,
  id: SOURCE_ID,
  kind: "source",
  revision: 1,
  updatedAt: NOW,
  sources: [],
  data: {
    title: "用户提交修正",
    sourceType: "community",
    url: null,
    retrievedAt: NOW,
    contentAsOf: null,
    licenseNotice: null,
    artifactSha256: null,
  },
};

const PR_BODY = [
  "## 修改内容",
  "- /data/location/city: 长春 → 上海",
  "",
  "## 来源与权利依据",
  "巡演群公告截图",
  "",
  "## 验证方式",
  "按公告核对",
  "",
  "## 贡献者声明",
  "贡献者：匿名（未验证）",
].join("\n");

const CURRENT_B64 = Buffer.from(`${JSON.stringify(CURRENT_RECORD, null, 2)}\n`, "utf8").toString("base64");

type Route = {
  match: (url: string, init?: RequestInit) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((entry) => entry.match(url, init));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

function post(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

function githubRoutes(options: { eventFileMissing?: boolean; siteverify?: "ok" | "fail" } = {}) {
  const routes: Route[] = [
    {
      match: (url) => url === "https://api.github.com/app/installations",
      handle: () => Response.json([{ id: 777 }]),
    },
    {
      match: (url) => url === "https://api.github.com/app/installations/777/access_tokens",
      handle: () => Response.json({ token: "ghs_bot", expires_at: "2026-12-11T01:00:00Z" }, { status: 201 }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/events/${EVENT_ID}.json`) && init?.method !== "PUT",
      handle: () =>
        options.eventFileMissing === true
          ? new Response("not found", { status: 404 })
          : Response.json({ sha: "eventsha", content: CURRENT_B64, encoding: "base64" }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/events/${EVENT_ID}.json`) && init?.method === "PUT",
      handle: () => Response.json({}, { status: 200 }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/sources/${SOURCE_ID}.json`) && init?.method !== "PUT",
      handle: () => new Response("not found", { status: 404 }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/sources/${SOURCE_ID}.json`) && init?.method === "PUT",
      handle: () => Response.json({}, { status: 201 }),
    },
    { match: (url) => url.endsWith("/git/ref/heads/main"), handle: () => Response.json({ object: { sha: "headsha" } }) },
    { match: (url) => url.endsWith("/git/refs"), handle: () => Response.json({}, { status: 201 }) },
    {
      match: (url) => url.endsWith("/pulls"),
      handle: () => Response.json({ number: 42, html_url: "https://github.com/solar-42/fddm/pull/42" }, { status: 201 }),
    },
  ];
  if (options.siteverify !== undefined) {
    routes.unshift({
      match: (url) => url === "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      handle: () => Response.json({ success: options.siteverify === "ok" }),
    });
  }
  return routedFetch(routes);
}

function contributeBody(): Record<string, unknown> {
  return {
    record: AFTER_RECORD,
    sourceRecord: SOURCE_RECORD,
    title: "资料修正：长春站巡演",
    body: PR_BODY,
    turnstileToken: "",
    statement: "巡演群公告截图，场地城市应为上海",
  };
}

describe("POST /api/gh/contribute", () => {
  beforeEach(() => {
    resetGhAppTokenCache();
  });

  it("creates the branch, writes both records and opens a PR", async () => {
    const { fetch: upstream, calls } = githubRoutes();
    const app = createApiApp({ fetchUpstream: upstream, now: () => CLOCK });
    const res = await app.request(
      "/api/gh/contribute",
      post(contributeBody(), { "CF-Connecting-IP": "203.0.113.5" }),
      APP_ENV,
    );
    expect(res.status).toBe(201);
    const payload = (await res.json()) as { prUrl: string; prNumber: number; branch: string };
    expect(payload).toEqual({
      prUrl: "https://github.com/solar-42/fddm/pull/42",
      prNumber: 42,
      branch: `bot/contribute/${EVENT_ID.slice(0, 8)}-${CLOCK}`,
    });

    const branchCall = calls.find((call) => call.url.endsWith("/git/refs"));
    expect(JSON.parse(String(branchCall?.init?.body))).toEqual({
      ref: `refs/heads/${payload.branch}`,
      sha: "headsha",
    });

    const puts = calls.filter((call) => call.init?.method === "PUT");
    expect(puts).toHaveLength(2);
    const sourcePut = puts[0];
    expect(sourcePut?.url).toBe(
      `https://api.github.com/repos/solar-42/fddm/contents/data/sources/${SOURCE_ID}.json`,
    );
    const sourceBody = JSON.parse(String(sourcePut?.init?.body)) as {
      content: string;
      branch: string;
      message: string;
      sha?: string;
    };
    expect(sourceBody.sha).toBeUndefined();
    expect(sourceBody.branch).toBe(payload.branch);
    expect(sourceBody.message).toBe("资料修正: 长春站巡演 (r5→r6)");
    const sourceText = Buffer.from(sourceBody.content, "base64").toString("utf8");
    expect(sourceText.endsWith("\n")).toBe(true);
    expect((JSON.parse(sourceText) as { id: string }).id).toBe(SOURCE_ID);

    const eventPut = puts[1];
    expect(eventPut?.url).toBe(`https://api.github.com/repos/solar-42/fddm/contents/data/events/${EVENT_ID}.json`);
    const eventBody = JSON.parse(String(eventPut?.init?.body)) as { content: string; sha: string };
    expect(eventBody.sha).toBe("eventsha");
    const eventText = Buffer.from(eventBody.content, "base64").toString("utf8");
    expect(eventText).toContain('"revision": 6');
    expect(eventText).toContain("上海");

    const prCall = calls.find((call) => call.url.endsWith("/pulls"));
    const prBody = JSON.parse(String(prCall?.init?.body)) as { title: string; head: string; base: string; body: string };
    expect(prBody.title).toBe("资料修正：长春站巡演");
    expect(prBody.head).toBe(payload.branch);
    expect(prBody.base).toBe("main");
    expect(prBody.body).toBe(PR_BODY);
  });

  it("rejects validation failures with 422 and a machine code", async () => {
    const { fetch: upstream, calls } = githubRoutes();
    const app = createApiApp({ fetchUpstream: upstream, now: () => CLOCK });
    const res = await app.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), record: { ...AFTER_RECORD, revision: 5 } }),
      APP_ENV,
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "invalid_contribution", code: "revision_not_bumped" });
    expect(calls.some((call) => call.init?.method === "PUT")).toBe(false);
    expect(calls.some((call) => call.url.endsWith("/pulls"))).toBe(false);
  });

  it("returns 404 when the upstream event file is missing", async () => {
    const { fetch: upstream } = githubRoutes({ eventFileMissing: true });
    const app = createApiApp({ fetchUpstream: upstream, now: () => CLOCK });
    const res = await app.request("/api/gh/contribute", post(contributeBody()), APP_ENV);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "record_not_found" });
  });

  it("enforces turnstile when a secret is configured", async () => {
    const env: ApiEnv = { ...APP_ENV, TURNSTILE_SECRET: "ts_secret" };
    const failing = githubRoutes({ siteverify: "fail" });
    const app = createApiApp({ fetchUpstream: failing.fetch, now: () => CLOCK });
    const denied = await app.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), turnstileToken: "token" }),
      env,
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "turnstile_failed" });
    expect(failing.calls.some((call) => call.url.includes("api.github.com"))).toBe(false);

    resetGhAppTokenCache();
    const passing = githubRoutes({ siteverify: "ok" });
    const app2 = createApiApp({ fetchUpstream: passing.fetch, now: () => CLOCK });
    const accepted = await app2.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), turnstileToken: "token" }),
      env,
    );
    expect(accepted.status).toBe(201);
  });

  it("allows 3 contributions per hour per ip when the KV is bound", async () => {
    const store = new Map<string, string>();
    const kv: RateLimitKV = {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value) => {
        store.set(key, value);
      },
    };
    const env: ApiEnv = { RATE_LIMIT: kv };
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch, now: () => CLOCK });
    for (let index = 0; index < 3; index += 1) {
      const res = await app.request("/api/gh/contribute", post({}, { "CF-Connecting-IP": "203.0.113.7" }), env);
      expect(res.status).toBe(400);
    }
    const blocked = await app.request("/api/gh/contribute", post({}, { "CF-Connecting-IP": "203.0.113.7" }), env);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "rate_limited" });
    const otherIp = await app.request("/api/gh/contribute", post({}, { "CF-Connecting-IP": "203.0.113.8" }), env);
    expect(otherIp.status).toBe(400);
  });

  it("returns 503 when the GitHub App is not configured", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch, now: () => CLOCK });
    const res = await app.request("/api/gh/contribute", post(contributeBody()), {});
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "bot_not_configured" });
  });

  it("requires the title prefix to match the validated scenario", async () => {
    const badPrefixApp = createApiApp({ fetchUpstream: githubRoutes().fetch, now: () => CLOCK });
    const badPrefix = await badPrefixApp.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), title: "更新资料：长春站巡演" }),
      APP_ENV,
    );
    expect(badPrefix.status).toBe(422);
    expect(await badPrefix.json()).toEqual({ error: "invalid_title_prefix" });

    resetGhAppTokenCache();
    const mismatchApp = createApiApp({ fetchUpstream: githubRoutes().fetch, now: () => CLOCK });
    const mismatch = await mismatchApp.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), title: "视频补充：长春站巡演" }),
      APP_ENV,
    );
    expect(mismatch.status).toBe(422);
    expect(await mismatch.json()).toEqual({ error: "title_prefix_mismatch" });
  });
});
