import {
  channelSchema,
  manifestSchema,
  RELEASE_ASSET_BASE,
  RELEASE_LATEST_URL,
  sha256Hex,
} from "@nexttimeplayer/shared";
import { Hono } from "hono";
import { mountBiliRoutes, type EdgeCacheLike } from "./bili";
import type { AppBindings } from "./env";
import { mountGhRoutes } from "./gh";

export interface ApiDeps {
  fetchUpstream?: typeof fetch;
  now?: () => number;
  audioTtfbMs?: number;
  audioChunkMs?: number;
  audioHedgeMs?: number;
  edgeCache?: EdgeCacheLike | null;
}

const SHA_RE = /^[0-9a-f]{64}$/;

function contentTypeOf(url: string): string {
  return url.endsWith(".json") ? "application/json; charset=utf-8" : "application/gzip";
}

async function getEdgeCache(): Promise<Cache | null> {
  try {
    if (typeof caches === "undefined") return null;
    const workerCaches = caches as CacheStorage & { default?: Cache };
    return workerCaches.default ?? null;
  } catch {
    return null;
  }
}

async function serveAsset(
  fetchUpstream: typeof fetch,
  url: string,
  expectedSha256: string | null,
  immutable: boolean,
  waitUntil: (p: Promise<unknown>) => void,
): Promise<Response> {
  const cache = await getEdgeCache();
  const cacheKey = new Request(
    `https://ntp-mirror.internal/${encodeURIComponent(url)}?sha256=${expectedSha256 ?? "none"}`,
  );
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, hit);
  }
  let upstream: Response;
  try {
    upstream = await fetchUpstream(url, {
      headers: { "User-Agent": "NextTimePlayer-CatalogMirror" },
      redirect: "follow",
    });
  } catch {
    return Response.json({ error: "upstream_unreachable" }, { status: 502 });
  }
  if (!upstream.ok) {
    return Response.json({ error: "upstream_unavailable", upstreamStatus: upstream.status }, { status: 502 });
  }
  const bytes = new Uint8Array(await upstream.arrayBuffer());
  if (expectedSha256 !== null && (await sha256Hex(bytes)) !== expectedSha256) {
    return Response.json({ error: "checksum_mismatch" }, { status: 503 });
  }
  const response = new Response(bytes, {
    headers: {
      "Content-Type": contentTypeOf(url),
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=60",
    },
  });
  if (cache) waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

export function createApiApp(deps: ApiDeps = {}): Hono<AppBindings> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const app = new Hono<AppBindings>();

  app.use("/api/*", async (c, next) => {
    await next();
    c.res.headers.set("Access-Control-Allow-Origin", "*");
  });

  mountBiliRoutes(app, {
    fetchUpstream,
    audioTtfbMs: deps.audioTtfbMs,
    audioChunkMs: deps.audioChunkMs,
    audioHedgeMs: deps.audioHedgeMs,
    edgeCache: deps.edgeCache,
  });
  mountGhRoutes(app, { fetchUpstream, now: deps.now });

  const waitUntilFor = (c: { executionCtx?: { waitUntil?: (p: Promise<unknown>) => void } }) =>
    (p: Promise<unknown>) => {
      try {
        c.executionCtx?.waitUntil?.(p);
      } catch {
        void p;
      }
    };

  app.get("/api/catalog/latest", async (c) => {
    const response = await serveAsset(fetchUpstream, RELEASE_LATEST_URL, null, false, waitUntilFor(c));
    if (!response.ok) return response;
    let valid: boolean;
    try {
      valid = channelSchema.safeParse(await response.clone().json()).success;
    } catch {
      valid = false;
    }
    if (!valid) return Response.json({ error: "invalid_channel" }, { status: 502 });
    return response;
  });

  app.get("/api/catalog/manifest", async (c) => {
    const response = await serveAsset(fetchUpstream, `${RELEASE_ASSET_BASE}manifest.json`, null, false, waitUntilFor(c));
    if (!response.ok) return response;
    let valid: boolean;
    try {
      valid = manifestSchema.safeParse(await response.clone().json()).success;
    } catch {
      valid = false;
    }
    if (!valid) return Response.json({ error: "invalid_manifest" }, { status: 502 });
    return response;
  });

  app.get("/api/catalog/snapshot", async (c) => {
    const sha = c.req.query("sha256") ?? null;
    if (sha !== null && !SHA_RE.test(sha)) return Response.json({ error: "invalid_sha256" }, { status: 400 });
    return serveAsset(fetchUpstream, `${RELEASE_ASSET_BASE}snapshot.ndjson.gz`, sha, sha !== null, waitUntilFor(c));
  });

  app.get("/api/catalog/delta", async (c) => {
    const from = Number(c.req.query("from"));
    if (!Number.isInteger(from) || from < 1) return Response.json({ error: "invalid_from" }, { status: 400 });
    const sha = c.req.query("sha256") ?? null;
    if (sha !== null && !SHA_RE.test(sha)) return Response.json({ error: "invalid_sha256" }, { status: 400 });
    return serveAsset(fetchUpstream, `${RELEASE_ASSET_BASE}delta-from-${from}.ndjson.gz`, sha, sha !== null, waitUntilFor(c));
  });

  app.notFound(() => Response.json({ error: "not_found" }, { status: 404 }));
  app.onError(() => Response.json({ error: "internal" }, { status: 500 }));
  return app;
}
