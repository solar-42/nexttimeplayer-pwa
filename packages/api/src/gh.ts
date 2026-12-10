import type { Context, Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "./env";

export interface GhDeps {
  fetchUpstream?: typeof fetch;
  now?: () => number;
}

export const jsonError = (status: number, code: string): Response => Response.json({ error: code }, { status });

function withNoStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

export function ipOf(request: Request): string {
  const cf = request.headers.get("CF-Connecting-IP");
  if (cf !== null && cf !== "") return cf;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded !== undefined && forwarded !== "" ? forwarded : "unknown";
}

export function createIpLimiter(options: { limit: number; windowMs: number; now: () => number }): (ip: string) => boolean {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (ip) => {
    const now = options.now();
    const bucket = buckets.get(ip);
    if (bucket === undefined || bucket.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + options.windowMs });
      return true;
    }
    if (bucket.count >= options.limit) return false;
    bucket.count += 1;
    return true;
  };
}

async function readJsonBody<T>(c: Context<AppBindings>, schema: z.ZodType<T>): Promise<T | Response> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return jsonError(400, "invalid_json");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "invalid_body");
  return parsed.data;
}

const deviceCodeSchema = z.object({
  client_id: z.string().min(1).max(200),
  scope: z.string().min(1).max(200).default("public_repo"),
});

const deviceTokenSchema = z.object({
  client_id: z.string().min(1).max(200),
  device_code: z.string().min(1).max(500),
  grant_type: z.literal("urn:ietf:params:oauth:grant-type:device_code"),
});

const pullCreateSchema = z.object({
  title: z.string().min(1).max(256),
  head: z.string().min(1).max(256),
  base: z.string().min(1).max(100),
  body: z.string().max(60_000),
});

async function forwardForm(
  fetchUpstream: typeof fetch,
  url: string,
  form: URLSearchParams,
): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await fetchUpstream(url, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
  } catch {
    return jsonError(502, "upstream_unreachable");
  }
  return withNoStore(
    new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    }),
  );
}

function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Max-Age": "86400",
    },
  });
}

export function mountGhRoutes(app: Hono<AppBindings>, deps: GhDeps = {}): void {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const now = deps.now ?? Date.now;
  const limiter = createIpLimiter({ limit: 20, windowMs: 60_000, now });

  app.use("/api/gh/*", async (c, next) => {
    if (c.req.method === "OPTIONS") return preflight();
    if (!limiter(ipOf(c.req.raw))) return withNoStore(jsonError(429, "rate_limited"));
    await next();
    c.res.headers.set("Cache-Control", "no-store");
  });

  app.post("/api/gh/device-code", async (c) => {
    const body = await readJsonBody(c, deviceCodeSchema);
    if (body instanceof Response) return body;
    const form = new URLSearchParams({ client_id: body.client_id, scope: body.scope });
    return forwardForm(fetchUpstream, "https://github.com/login/device/code", form);
  });

  app.post("/api/gh/device-token", async (c) => {
    const body = await readJsonBody(c, deviceTokenSchema);
    if (body instanceof Response) return body;
    const form = new URLSearchParams({
      client_id: body.client_id,
      device_code: body.device_code,
      grant_type: body.grant_type,
    });
    return forwardForm(fetchUpstream, "https://github.com/login/oauth/access_token", form);
  });

  app.post("/api/gh/pulls", async (c) => {
    const authorization = c.req.header("authorization") ?? "";
    if (!/^Bearer\s+\S+$/.test(authorization)) return jsonError(401, "missing_token");
    const body = await readJsonBody(c, pullCreateSchema);
    if (body instanceof Response) return body;
    let upstream: Response;
    try {
      upstream = await fetchUpstream("https://api.github.com/repos/solar-42/fddm/pulls", {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: authorization,
          "Content-Type": "application/json",
          "User-Agent": "NextTimePlayer",
        },
        body: JSON.stringify(body),
      });
    } catch {
      return jsonError(502, "upstream_unreachable");
    }
    return withNoStore(
      new Response(await upstream.text(), {
        status: upstream.status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }),
    );
  });
}
