/// <reference lib="webworker" />
import { dedupeManifest } from "./sw/manifest";
import {
  AudioFillController,
  FILL_MAX_BYTES,
  FILL_RETRY_MS,
  FILL_WAIT_MS,
  isWebKitLike,
  offlineKeyFor,
  parseStreamParams,
  serveBlobResponse,
} from "./sw/stream";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

const AUDIO_CACHE = "audio-v1";
const AUDIO_HOST = "offline.local";
const AUDIO_PATH = "/audio/";
const STREAM_PATH = "/api/bili/stream";
const PRECACHE_PREFIX = "app-shell-";

const MANIFEST = dedupeManifest(self.__WB_MANIFEST);

function buildId(): string {
  let sum = 0;
  for (const entry of MANIFEST) {
    const text = entry.url + (entry.revision ?? "");
    for (let i = 0; i < text.length; i += 1) {
      sum = (sum * 31 + text.charCodeAt(i)) >>> 0;
    }
  }
  return sum.toString(36);
}

const PRECACHE = `${PRECACHE_PREFIX}${buildId()}`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE);
      // 逐条缓存：任何单个资产失败只丢离线副本，不能让 addAll 的原子性拖垮整个 SW 安装
      await Promise.allSettled(MANIFEST.map((entry) => cache.add(entry.url)));
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key.startsWith(PRECACHE_PREFIX) && key !== PRECACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});

const filler = new AudioFillController({
  fetchImpl: (url, init) => fetch(url, init),
  openCache: () => caches.open(AUDIO_CACHE),
  // 省流量模式绝不后台整段下载；Chromium 系才会暴露 connection，WebKit 无此 API 按允许处理
  shouldFill: () => {
    const connection = (self.navigator as WorkerNavigator & { connection?: { saveData?: boolean } }).connection;
    return connection?.saveData !== true;
  },
  maxBytes: FILL_MAX_BYTES,
  retryMs: FILL_RETRY_MS,
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function handleStream(request: Request, url: URL): Promise<Response> {
  const params = parseStreamParams(url);
  if (params === null) return fetch(request);
  // full=1 / chunk=1 是页面侧缓存下载请求，不是媒体拉流：直接透传，避免 SW 再起一次同曲填充
  if (params.full || params.chunk) return fetch(request);
  const key = offlineKeyFor(params.bvid, params.cid);
  const cache = await caches.open(AUDIO_CACHE);
  const cached = await cache.match(key);
  if (cached !== undefined) {
    return serveBlobResponse(request, await cached.blob(), cached.headers);
  }
  // WebKit 引擎先整段缓存再应答；等它落盘（上限 FILL_WAIT_MS），超时/失败才回退透传
  if (isWebKitLike(self.navigator.userAgent)) {
    filler.ensure(key, { bvid: params.bvid, cid: params.cid, quality: params.quality });
  }
  const pending = filler.pending(key);
  if (pending !== undefined) {
    await Promise.race([pending, delay(FILL_WAIT_MS)]);
    const afterWait = await cache.match(key);
    if (afterWait !== undefined) {
      return serveBlobResponse(request, await afterWait.blob(), afterWait.headers);
    }
  }
  return fetch(request);
}

async function handleAudio(request: Request, url: URL): Promise<Response> {
  const cache = await caches.open(AUDIO_CACHE);
  const cached = await cache.match(url.href);
  if (cached === undefined) {
    const [bvid = "", cid = ""] = url.pathname.slice(AUDIO_PATH.length).split("/");
    if (bvid !== "" && cid !== "") {
      return Response.redirect(
        `/api/bili/stream?bvid=${encodeURIComponent(bvid)}&cid=${encodeURIComponent(cid)}&q=high`,
        302,
      );
    }
    return new Response(null, { status: 404 });
  }
  return serveBlobResponse(request, await cached.blob(), cached.headers);
}

async function networkFirstNavigation(request: Request): Promise<Response> {
  try {
    return await fetch(request);
  } catch {
    const fallback = await caches.match("/index.html");
    return fallback ?? new Response("offline", { status: 503, headers: { "content-type": "text/plain" } });
  }
}

async function cacheFirstShell(request: Request): Promise<Response> {
  const cache = await caches.open(PRECACHE);
  const cached = await cache.match(request);
  if (cached !== undefined) {
    return cached;
  }
  return fetch(request);
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.hostname === AUDIO_HOST && url.pathname.startsWith(AUDIO_PATH)) {
    event.respondWith(handleAudio(event.request, url));
    return;
  }
  if (event.request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(event.request));
    return;
  }
  if (event.request.method === "GET" && url.origin === self.location.origin && url.pathname === STREAM_PATH) {
    event.respondWith(handleStream(event.request, url));
    return;
  }
  if (event.request.method === "GET" && url.origin === self.location.origin) {
    event.respondWith(cacheFirstShell(event.request));
  }
});
