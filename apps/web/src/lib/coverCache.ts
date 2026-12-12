import { useEffect, useState } from "react";

const CACHE_NAME = "ntp-covers-v1";
const FETCH_TIMEOUT_MS = 10_000;
const inflight = new Map<string, Promise<string | null>>();

export function coverProxyUrl(pic: string): string {
  return `/api/bili/cover?src=${encodeURIComponent(pic)}`;
}

function cacheUsable(): boolean {
  return typeof caches !== "undefined";
}

// CSP img-src 只放行 'self' data:，object URL 会被拦；封面转 base64 data URL 渲染
async function blobToDataUrl(blob: Blob): Promise<string | null> {
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    const type = blob.type === "" ? "image/jpeg" : blob.type;
    return `data:${type};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}

async function loadCover(url: string): Promise<string | null> {
  let blob: Blob | null = null;
  try {
    const cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(url);
    if (hit !== undefined) blob = await hit.blob();
  } catch {
    // 缓存不可读时回退网络
  }
  if (blob === null) {
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    } catch {
      return null;
    }
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "";
    if (!type.toLowerCase().startsWith("image/")) return null;
    // 先读完字节再写缓存：iOS Safari 下流式 clone 直接落盘会写出空条目
    blob = await res.blob();
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(url, new Response(blob, { headers: { "Content-Type": type } }));
    } catch {
      // 缓存写入失败不影响本次显示
    }
  }
  return blobToDataUrl(blob);
}

function sharedLoad(url: string): Promise<string | null> {
  const pending = inflight.get(url);
  if (pending !== undefined) return pending;
  const task = loadCover(url).finally(() => inflight.delete(url));
  inflight.set(url, task);
  return task;
}

export function useCoverUrl(pic: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (pic === null || pic === undefined || pic === "") {
      setUrl(null);
      return;
    }
    const proxy = coverProxyUrl(pic);
    if (!cacheUsable()) {
      setUrl(proxy);
      return;
    }
    let cancelled = false;
    void sharedLoad(proxy).then((dataUrl) => {
      if (cancelled) return;
      // 网络与缓存都失败时保留渐变底，不挂破图
      setUrl(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [pic]);

  return url;
}
