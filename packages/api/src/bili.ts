import {
  BVID_RE,
  biliResolveResponseSchema,
  type BiliResolveResponse,
} from "@nexttimeplayer/shared";
import type { Hono } from "hono";

export interface BiliDeps {
  fetchUpstream?: typeof fetch;
}

const VIEW_URL = "https://api.bilibili.com/x/web-interface/view";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const UPSTREAM_HEADERS = { "User-Agent": UA, Referer: "https://www.bilibili.com/" };
const RESOLVE_TTL_MS = 10 * 60 * 1000;

const jsonError = (status: number, code: string) => Response.json({ error: code }, { status });

interface ViewJson {
  code?: number;
  data?: {
    bvid?: string;
    title?: string;
    desc?: string;
    duration?: number;
    pages?: Array<{ cid?: number | string; page?: number; part?: string; duration?: number }>;
  };
}

const bvidInText = (text: string): string | null => text.match(/BV[0-9A-Za-z]{10}/)?.[0] ?? null;

export function mountBiliRoutes(app: Hono, deps: BiliDeps = {}): void {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const resolveCache = new Map<string, { expiresAt: number; value: BiliResolveResponse }>();

  async function resolveBvidFromUrl(raw: string): Promise<string | null> {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return bvidInText(raw);
    }
    const direct = bvidInText(parsed.pathname + parsed.search);
    if (direct !== null) return direct;
    if (parsed.hostname === "b23.tv" || parsed.hostname.endsWith(".b23.tv")) {
      try {
        const landed = await fetchUpstream(parsed.toString(), { redirect: "follow", headers: UPSTREAM_HEADERS });
        return bvidInText(landed.url ?? "");
      } catch {
        return null;
      }
    }
    return null;
  }

  async function fetchResolve(bvid: string): Promise<BiliResolveResponse | null> {
    const cached = resolveCache.get(bvid);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    let json: ViewJson;
    try {
      const res = await fetchUpstream(`${VIEW_URL}?bvid=${bvid}`, { headers: UPSTREAM_HEADERS });
      if (!res.ok) return null;
      json = (await res.json()) as ViewJson;
    } catch {
      return null;
    }
    if (json.code !== 0 || !json.data) return null;
    const data = json.data;
    const parsed = biliResolveResponseSchema.safeParse({
      bvid: data.bvid ?? bvid,
      title: data.title ?? "",
      desc: data.desc ?? "",
      duration: data.duration ?? 0,
      pages: (data.pages ?? []).map((p, index) => ({
        cid: String(p.cid ?? ""),
        page: p.page ?? index + 1,
        part: p.part ?? "",
        duration: p.duration ?? 0,
      })),
    });
    if (!parsed.success) return null;
    resolveCache.set(bvid, { expiresAt: Date.now() + RESOLVE_TTL_MS, value: parsed.data });
    return parsed.data;
  }

  app.get("/api/bili/resolve", async (c) => {
    const bvidParam = c.req.query("bvid");
    const urlParam = c.req.query("url");
    let bvid: string | null;
    if (bvidParam !== undefined) {
      if (!BVID_RE.test(bvidParam)) return jsonError(400, "invalid_bvid");
      bvid = bvidParam;
    } else if (urlParam !== undefined) {
      bvid = await resolveBvidFromUrl(urlParam);
      if (bvid === null) return jsonError(400, "invalid_url");
    } else {
      return jsonError(400, "missing_param");
    }
    const resolved = await fetchResolve(bvid);
    if (resolved === null) return jsonError(502, "upstream_unavailable");
    return Response.json(resolved);
  });
}
