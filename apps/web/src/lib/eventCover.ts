import type { EventRecord } from "@nexttimeplayer/shared";
import { useEffect, useState } from "react";
import { biliApi, isBilibiliUrl } from "./bili";
import { useCoverUrl } from "./coverCache";

// resolve 结果按视频 URL 进程内缓存：歌单、页面往返等场景避免重复请求
const picByUrl = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

export function dataCoverPic(event: EventRecord): string | null {
  const cover = (event.data as { cover?: unknown }).cover;
  return typeof cover === "string" && cover !== "" ? cover : null;
}

export function firstBiliVideoUrl(event: EventRecord): string | null {
  const biliLinks = event.data.links.filter((link) => isBilibiliUrl(link.url));
  const video = biliLinks.find((link) => link.kind === "video");
  return (video ?? biliLinks[0])?.url ?? null;
}

function resolvePic(url: string): Promise<string | null> {
  if (picByUrl.has(url)) return Promise.resolve(picByUrl.get(url) ?? null);
  const running = pending.get(url);
  if (running !== undefined) return running;
  const task = biliApi
    .resolve(url)
    .then((res) => (typeof res.pic === "string" && res.pic !== "" ? res.pic : null))
    .catch(() => null)
    .then((pic) => {
      picByUrl.set(url, pic);
      return pic;
    })
    .finally(() => pending.delete(url));
  pending.set(url, task);
  return task;
}

// 封面回退规则：演出数据自带封面优先，否则用第一个 B站现场视频的封面
export async function eventCoverPic(event: EventRecord): Promise<string | null> {
  const direct = dataCoverPic(event);
  if (direct !== null) return direct;
  const biliUrl = firstBiliVideoUrl(event);
  if (biliUrl === null) return null;
  return resolvePic(biliUrl);
}

export function useEventCoverUrl(event: EventRecord): string | null {
  const direct = dataCoverPic(event);
  const biliUrl = direct === null ? firstBiliVideoUrl(event) : null;
  const [pic, setPic] = useState<string | null>(direct);

  useEffect(() => {
    if (direct !== null) {
      setPic(direct);
      return;
    }
    if (biliUrl === null) {
      setPic(null);
      return;
    }
    let cancelled = false;
    void resolvePic(biliUrl).then((resolved) => {
      if (!cancelled) setPic(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [direct, biliUrl]);

  return useCoverUrl(pic);
}
