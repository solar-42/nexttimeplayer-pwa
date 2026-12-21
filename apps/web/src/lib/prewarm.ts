import { biliApi } from "./bili";
import { getNetworkInformation } from "./network";

// 播放预热：提前请求播放列表/首字节，让服务端的 playurl 解析缓存与
// HLS 索引探测在用户点播放前完成。只预热服务端缓存，不存客户端状态。
const PREWARM_TTL_MS = 5 * 60 * 1000;
const warmedAt = new Map<string, number>();

export function supportsNativeHls(element?: HTMLAudioElement): boolean {
  if (typeof navigator === "undefined" || typeof Audio === "undefined") return false;
  const ua = navigator.userAgent;
  const iOS = /iPad|iPhone|iPod|CriOS|FxiOS|EdgiOS/.test(ua);
  const safari = /AppleWebKit\//.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/.test(ua);
  if (!iOS && !safari) return false;
  return (element ?? new Audio()).canPlayType("application/vnd.apple.mpegurl") !== "";
}

export interface PrewarmOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export function prewarmTrack(
  bvid: string,
  cid: string,
  quality: "high" | "low",
  options: PrewarmOptions = {},
): void {
  if (bvid === "" || cid === "") return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  if (getNetworkInformation()?.saveData === true) return;
  const key = `${bvid}:${cid}:${quality}`;
  const now = (options.now ?? Date.now)();
  const last = warmedAt.get(key);
  if (last !== undefined && now - last < PREWARM_TTL_MS) return;
  warmedAt.set(key, now);
  const fetchImpl = options.fetchImpl ?? fetch;
  const url = biliApi.streamUrl(bvid, cid, quality);
  const nativeHls = supportsNativeHls();
  const init: RequestInit = nativeHls ? {} : { headers: { Range: "bytes=0-0" } };
  const target = nativeHls ? `${url}&hls=1` : url;
  void fetchImpl(target, init)
    .then((res) => {
      if (!res.ok && warmedAt.get(key) === now) warmedAt.delete(key);
      return res.body?.cancel().catch(() => undefined);
    })
    .catch(() => {
      // 预热失败不影响播放；清掉标记允许下次重试
      if (warmedAt.get(key) === now) warmedAt.delete(key);
    });
}

/** 仅供测试重置去重表 */
export function resetPrewarmForTest(): void {
  warmedAt.clear();
}
