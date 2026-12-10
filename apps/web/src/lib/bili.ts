import {
  BVID_RE,
  biliResolveResponseSchema,
  biliSubtitleBodySchema,
  biliSubtitlesResponseSchema,
  type BiliResolveResponse,
  type BiliSubtitleBody,
  type BiliSubtitlesResponse,
} from "@nexttimeplayer/shared";

const RESOLVE_TIMEOUT_MS = 10_000;

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export function isBilibiliUrl(url: string): boolean {
  const host = hostOf(url);
  return host === "bilibili.com" || host.endsWith(".bilibili.com") || host === "b23.tv" || host.endsWith(".b23.tv");
}

export const biliApi = {
  async resolve(target: string): Promise<BiliResolveResponse> {
    const query = BVID_RE.test(target) ? `bvid=${target}` : `url=${encodeURIComponent(target)}`;
    const res = await fetch(`/api/bili/resolve?${query}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`resolve -> HTTP ${res.status}`);
    return biliResolveResponseSchema.parse(await res.json());
  },

  async subtitles(bvid: string, cid: string, cookie: string | null): Promise<BiliSubtitlesResponse> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (cookie !== null && cookie !== "") headers["X-Bili-Cookie"] = cookie;
    const res = await fetch(
      `/api/bili/subtitles?bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}`,
      { headers, signal: AbortSignal.timeout(RESOLVE_TIMEOUT_MS) },
    );
    if (!res.ok) throw new Error(`subtitles -> HTTP ${res.status}`);
    return biliSubtitlesResponseSchema.parse(await res.json());
  },

  async subtitle(src: string): Promise<BiliSubtitleBody> {
    const res = await fetch(`/api/bili/subtitle?src=${encodeURIComponent(src)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`subtitle -> HTTP ${res.status}`);
    return biliSubtitleBodySchema.parse(await res.json());
  },

  streamUrl(bvid: string, cid: string, q: "high" | "low"): string {
    return `/api/bili/stream?bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}&q=${q}`;
  },
};
