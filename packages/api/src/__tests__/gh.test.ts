import { describe, expect, it } from "vitest";
import { createApiApp } from "../catalog";
import type { ApiEnv } from "../env";

type Route = {
  match: (url: string) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((entry) => entry.match(url));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

function post(path: string, body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(body),
  };
}

describe("/api/gh/device-code", () => {
  it("forwards the form-encoded request and returns the upstream body verbatim", async () => {
    const upstreamBody = JSON.stringify({ device_code: "dc", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 });
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url === "https://github.com/login/device/code", handle: () => new Response(upstreamBody, { status: 200, headers: JSON_HEADERS }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid", scope: "public_repo" }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(upstreamBody);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const call = calls[0];
    expect(call?.url).toBe("https://github.com/login/device/code");
    const forwarded = new URLSearchParams(String(call?.init?.body));
    expect(forwarded.get("client_id")).toBe("cid");
    expect(forwarded.get("scope")).toBe("public_repo");
    expect((call?.init?.headers as Record<string, string>).Accept).toBe("application/json");
  });

  it("rejects invalid JSON and invalid bodies with 400", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch });
    const badJson = await app.request("/api/gh/device-code", { method: "POST", headers: JSON_HEADERS, body: "{" });
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: "invalid_json" });
    const badBody = await app.request("/api/gh/device-code", post("/api/gh/device-code", { client_id: "" }));
    expect(badBody.status).toBe(400);
    expect(await badBody.json()).toEqual({ error: "invalid_body" });
  });

  it("maps upstream network failures to 502", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    const app = createApiApp({ fetchUpstream: failing });
    const res = await app.request("/api/gh/device-code", post("/api/gh/device-code", { client_id: "cid" }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_unreachable" });
  });
});

describe("/api/gh/device-token", () => {
  it("forwards grant_type and requires the exact device grant", async () => {
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url === "https://github.com/login/oauth/access_token", handle: () => Response.json({ error: "authorization_pending" }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const ok = await app.request(
      "/api/gh/device-token",
      post("/api/gh/device-token", { client_id: "cid", device_code: "dc", grant_type: "urn:ietf:params:oauth:grant-type:device_code" }),
    );
    expect(ok.status).toBe(200);
    const forwarded = new URLSearchParams(String(calls[0]?.init?.body));
    expect(forwarded.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:device_code");
    expect(forwarded.get("device_code")).toBe("dc");
    const wrong = await app.request(
      "/api/gh/device-token",
      post("/api/gh/device-token", { client_id: "cid", device_code: "dc", grant_type: "password" }),
    );
    expect(wrong.status).toBe(400);
  });
});

describe("/api/gh/pulls", () => {
  it("requires a bearer token and forwards JSON to api.github.com", async () => {
    const created = JSON.stringify({ number: 12, html_url: "https://github.com/solar-42/fddm/pull/12" });
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url === "https://api.github.com/repos/solar-42/fddm/pulls", handle: () => new Response(created, { status: 201, headers: JSON_HEADERS }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const noAuth = await app.request(
      "/api/gh/pulls",
      post("/api/gh/pulls", { title: "t", head: "octocat:contribute/evt-x-1", base: "main", body: "b" }),
    );
    expect(noAuth.status).toBe(401);
    expect(await noAuth.json()).toEqual({ error: "missing_token" });

    const res = await app.request(
      "/api/gh/pulls",
      post(
        "/api/gh/pulls",
        { title: "资料修正：长春站巡演", head: "octocat:contribute/evt-11111111-1", base: "main", body: "正文" },
        { Authorization: "Bearer gho_test" },
      ),
    );
    expect(res.status).toBe(201);
    expect(await res.text()).toBe(created);
    const call = calls[0];
    expect((call?.init?.headers as Record<string, string>).Authorization).toBe("Bearer gho_test");
    const sent = JSON.parse(String(call?.init?.body)) as { title: string; head: string; base: string };
    expect(sent.base).toBe("main");
    expect(sent.head).toBe("octocat:contribute/evt-11111111-1");
  });

  it("answers CORS preflight for the gh namespace", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch });
    const res = await app.request("/api/gh/pulls", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
    expect(res.headers.get("access-control-allow-headers")).toContain("authorization");
  });
});

describe("rate limiting", () => {
  it("allows 20 requests per minute per ip and rejects the 21st with 429", async () => {
    const { fetch: upstream } = routedFetch([
      { match: () => true, handle: () => Response.json({ ok: true }) },
    ]);
    let clock = 1_000_000;
    const app = createApiApp({ fetchUpstream: upstream, now: () => clock });
    const env: ApiEnv = {};
    for (let index = 0; index < 20; index += 1) {
      const res = await app.request(
        "/api/gh/device-code",
        post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.9" }),
        env,
      );
      expect(res.status).toBe(200);
    }
    const limited = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.9" }),
      env,
    );
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "rate_limited" });
    const otherIp = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.10" }),
      env,
    );
    expect(otherIp.status).toBe(200);
    clock += 61_000;
    const afterWindow = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.9" }),
      env,
    );
    expect(afterWindow.status).toBe(200);
  });
});
