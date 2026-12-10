import {
  BVID_RE,
  biliResolveResponseSchema,
  type BiliResolveResponse,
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

  streamUrl(bvid: string, cid: string, q: "high" | "low"): string {
    return `/api/bili/stream?bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}&q=${q}`;
  },
};
