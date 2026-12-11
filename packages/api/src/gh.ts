import {
  bytesToBase64,
  contributionSourceRecordSchema,
  eventRecordSchema,
  prettyRecordJson,
  validateContributionRecords,
} from "@nexttimeplayer/shared";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { ApiEnv, AppBindings } from "./env";
import {
  GhAppError,
  createBranch,
  createPullRequest,
  getInstallationToken,
  getMainHeadSha,
  getRepoFile,
  putRepoFile,
} from "./ghApp";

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

const contributeSchema = z.object({
  record: z.unknown(),
  sourceRecord: z.unknown(),
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(60_000),
  turnstileToken: z.string().max(2048).default(""),
  statement: z.string().max(2000).default(""),
});

async function verifyTurnstile(
  fetchUpstream: typeof fetch,
  secret: string,
  token: string,
  ip: string,
): Promise<boolean> {
  if (token === "") return false;
  const form = new URLSearchParams({ secret, response: token });
  if (ip !== "unknown") form.set("remoteip", ip);
  try {
    const res = await fetchUpstream("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (res.status !== 200) return false;
    const payload: unknown = await res.json();
    return (
      typeof payload === "object" && payload !== null && "success" in payload && payload.success === true
    );
  } catch {
    return false;
  }
}

async function kvUnderLimit(env: ApiEnv, ip: string): Promise<boolean> {
  const kv = env.RATE_LIMIT;
  if (kv === undefined) return true;
  const key = `contrib:${ip}`;
  let raw: string | null;
  try {
    raw = await kv.get(key);
  } catch {
    return true;
  }
  const parsed = raw === null ? 0 : Number(raw);
  const count = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  if (count >= 3) return false;
  try {
    await kv.put(key, String(count + 1), { expirationTtl: 3600 });
  } catch {
    // KV 写入失败不阻塞贡献，限流属尽力而为
  }
  return true;
}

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

  app.post("/api/gh/contribute", async (c) => {
    const env = c.env;
    const ip = ipOf(c.req.raw);
    if (!(await kvUnderLimit(env, ip))) return jsonError(429, "rate_limited");

    const body = await readJsonBody(c, contributeSchema);
    if (body instanceof Response) return body;

    const secret = env.TURNSTILE_SECRET;
    if (secret !== undefined && secret !== "" && !(await verifyTurnstile(fetchUpstream, secret, body.turnstileToken, ip))) {
      return jsonError(403, "turnstile_failed");
    }

    const eventParsed = eventRecordSchema.safeParse(body.record);
    const sourceParsed = contributionSourceRecordSchema.safeParse(body.sourceRecord);
    if (!eventParsed.success || !sourceParsed.success) return jsonError(400, "invalid_body");
    const record = eventParsed.data;
    const sourceRecord = sourceParsed.data;
    if (!/^(资料修正|视频补充)：/.test(body.title)) return jsonError(422, "invalid_title_prefix");

    const ghDeps = { fetchUpstream, now };
    let token: string;
    try {
      token = await getInstallationToken(env, ghDeps);
    } catch (error) {
      if (error instanceof GhAppError && error.code === "app_not_configured") return jsonError(503, "bot_not_configured");
      return jsonError(502, "github_unreachable");
    }

    try {
      const currentFile = await getRepoFile(token, `data/events/${record.id}.json`, ghDeps);
      if (currentFile === null) return jsonError(404, "record_not_found");
      let currentJson: unknown;
      try {
        currentJson = JSON.parse(currentFile.content);
      } catch {
        return jsonError(502, "upstream_invalid_record");
      }
      const currentParsed = eventRecordSchema.safeParse(currentJson);
      if (!currentParsed.success) return jsonError(502, "upstream_invalid_record");

      const verdict = validateContributionRecords({ before: currentParsed.data, after: record, sourceRecord });
      if (!verdict.ok) {
        return Response.json({ error: "invalid_contribution", code: verdict.code }, { status: 422 });
      }
      const expectedPrefix = verdict.scenario === "video" ? "视频补充：" : "资料修正：";
      if (!body.title.startsWith(expectedPrefix)) return jsonError(422, "title_prefix_mismatch");

      const collision = await getRepoFile(token, `data/sources/${sourceRecord.id}.json`, ghDeps);
      if (collision !== null) return jsonError(409, "source_exists");

      const branch = `bot/contribute/${record.id.slice(0, 8)}-${now()}`;
      const label = verdict.scenario === "video" ? "视频补充" : "资料修正";
      const message = `${label}: ${record.data.title} (r${currentParsed.data.revision}→r${record.revision})`;
      const sourceBody = bytesToBase64(new TextEncoder().encode(prettyRecordJson(sourceRecord)));
      const eventBody = bytesToBase64(new TextEncoder().encode(prettyRecordJson(record)));
      const headSha = await getMainHeadSha(token, ghDeps);
      await createBranch(token, branch, headSha, ghDeps);
      await putRepoFile(
        token,
        { path: `data/sources/${sourceRecord.id}.json`, contentBase64: sourceBody, message, branch },
        ghDeps,
      );
      await putRepoFile(
        token,
        { path: `data/events/${record.id}.json`, contentBase64: eventBody, message, branch, sha: currentFile.sha },
        ghDeps,
      );
      const pr = await createPullRequest(token, { title: body.title, body: body.body, head: branch }, ghDeps);
      return Response.json({ prUrl: pr.htmlUrl, prNumber: pr.number, branch }, { status: 201 });
    } catch (error) {
      if (error instanceof GhAppError) {
        return error.code === "upstream_unreachable" ? jsonError(502, "github_unreachable") : jsonError(502, "github_rejected");
      }
      throw error;
    }
  });
}
