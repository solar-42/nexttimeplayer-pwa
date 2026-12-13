/// <reference lib="webworker" />
import { dedupeManifest } from "./sw/manifest";
import { serveBlobResponse } from "./sw/stream";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

const AUDIO_CACHE = "audio-v1";
const AUDIO_HOST = "offline.local";
const AUDIO_PATH = "/audio/";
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
  // 交由浏览器直接发送媒体 Range，请求不经过应用壳缓存。
  if (url.origin === self.location.origin && url.pathname === "/api/bili/stream") return;
  if (event.request.method === "GET" && url.origin === self.location.origin) {
    event.respondWith(cacheFirstShell(event.request));
  }
});
