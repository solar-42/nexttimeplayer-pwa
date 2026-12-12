// AbortSignal.timeout 在 iOS Safari 16.4 之前不存在；派发端自己做兜底，
// 否则老系统的整段缓存/填充会在创建 signal 时直接抛错而永不启动
export function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}
