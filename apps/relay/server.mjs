import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const DEFAULT_PORT = 8789;
const MAX_REDIRECTS = 4;
const UPSTREAM_TIMEOUT_MS = 15_000;
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const ALLOWED_HOSTS = ["api.bilibili.com", "b23.tv", "www.bilibili.com", "hdslb.com"];

export function authorized(provided, expected) {
  if (typeof provided !== "string" || expected === "") return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isAllowedTarget(target) {
  if (target.protocol !== "https:") return false;
  return ALLOWED_HOSTS.some((host) => target.hostname === host || target.hostname.endsWith(`.${host}`));
}

// 手动跟随重定向，逐跳校验白名单，避免经 b23 302 逃逸到任意主机
export async function fetchThrough(target, { cookie = null, fetchImpl = fetch, signal } = {}) {
  let current = target;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedTarget(current)) throw new Error("host_not_allowed");
    const headers = { "User-Agent": UA, Referer: "https://www.bilibili.com/" };
    // 用户 Cookie 只允许发往 api.bilibili.com，绝不发往 CDN 与跳转目标
    if (cookie !== null && cookie !== "" && current.hostname === "api.bilibili.com") headers.Cookie = cookie;
    const response = await fetchImpl(current, { headers, redirect: "manual", signal });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location === null) return { response, finalUrl: current };
      current = new URL(location, current);
      continue;
    }
    return { response, finalUrl: current };
  }
  throw new Error("too_many_redirects");
}

const jsonReply = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

export function createRelayHandler({ relayKey, fetchImpl = fetch }) {
  return async (req, res) => {
    const url = new URL(req.url ?? "/", "http://relay.local");
    if (url.pathname === "/__health") {
      jsonReply(res, 200, { ok: true });
      return;
    }
    if (!authorized(req.headers["x-relay-key"], relayKey)) {
      jsonReply(res, 401, { error: "unauthorized" });
      return;
    }
    if (req.method !== "GET") {
      jsonReply(res, 405, { error: "method_not_allowed" });
      return;
    }
    if (url.pathname !== "/__fetch") {
      jsonReply(res, 404, { error: "not_found" });
      return;
    }
    let target;
    try {
      target = new URL(url.searchParams.get("url") ?? "");
    } catch {
      jsonReply(res, 400, { error: "invalid_url" });
      return;
    }
    if (!isAllowedTarget(target)) {
      jsonReply(res, 400, { error: "host_not_allowed" });
      return;
    }
    const cookie = typeof req.headers.cookie === "string" ? req.headers.cookie : null;
    try {
      const { response, finalUrl } = await fetchThrough(target, {
        cookie,
        fetchImpl,
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      const body = Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status, {
        "content-type": response.headers.get("content-type") ?? "application/octet-stream",
        "cache-control": "no-store",
        "content-length": String(body.byteLength),
        "x-relay-final-url": finalUrl.toString(),
      });
      res.end(body);
    } catch {
      jsonReply(res, 502, { error: "upstream_unreachable" });
    }
  };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const relayKey = process.env.RELAY_KEY ?? "";
  if (relayKey === "") {
    console.error("缺少 RELAY_KEY 环境变量：export RELAY_KEY=<与 Pages 的 BILI_RELAY_KEY 相同的随机串>");
    process.exit(1);
  }
  const port = Number(process.env.PORT ?? DEFAULT_PORT);
  createServer(createRelayHandler({ relayKey })).listen(port, () => {
    console.log(`bili relay listening on http://127.0.0.1:${port}`);
  });
}
