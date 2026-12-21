import { trackKeyOf, type EventRecord, type Track } from "@nexttimeplayer/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { audioCacheKey, cacheTrack, deleteTrack, listCached, PLAYBACK_HAS_PRIORITY } from "../lib/audioCache";
import { biliApi, isBilibiliUrl } from "../lib/bili";
import { formatBytes } from "../lib/format";
import { buildQueue, type BiliSource } from "../lib/matching";
import { getSettings } from "../lib/db";
import { useOnline } from "../lib/network";
import { prewarmTrack } from "../lib/prewarm";
import { usePlayerStore } from "../lib/playerStore";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

type RowStatus =
  | { kind: "cached" }
  | { kind: "caching"; received: number; total?: number }
  | { kind: "absent"; message?: string };

export function EventTracks({ event }: { event: EventRecord }) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  // 解析失败回退到本地缓存时，列表完全来自缓存行：删除后该行没有可再播放的来源
  const [cachedOnly, setCachedOnly] = useState(false);
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const online = useOnline();
  const navigate = useNavigate();
  const playFrom = usePlayerStore((s) => s.playFrom);
  const seqRef = useRef(0);
  const biliLinks = useMemo(() => event.data.links.filter((link) => isBilibiliUrl(link.url)), [event]);

  useEffect(() => {
    if (biliLinks.length === 0) {
      setTracks([]);
      return;
    }
    const seq = ++seqRef.current;
    setTracks(null);
    setResolveError(null);
    setCachedOnly(false);
    void (async () => {
      const settled = await Promise.allSettled(biliLinks.map((link) => biliApi.resolve(link.url)));
      if (seq !== seqRef.current) return;
      const sources: BiliSource[] = [];
      settled.forEach((result, index) => {
        if (result.status === "fulfilled") {
          sources.push({ label: biliLinks[index]?.label ?? "", url: biliLinks[index]?.url ?? "", resolve: result.value });
        }
      });
      if (sources.length === 0) {
        // resolve 依赖在线接口（离线必失败）；回退展示本地已缓存曲目，保住离线播放与按曲删除能力
        const rows = await listCached(event.id).catch(() => []);
        if (seq !== seqRef.current) return;
        if (rows.length > 0) {
          setResolveError("未能解析在线曲目，仅显示已缓存曲目");
          setCachedOnly(true);
          // 离线列表来自已缓存的记录，首屏即应提供播放和删除操作。
          setStatus(Object.fromEntries(rows.map((row) => [row.key, { kind: "cached" }])));
          setTracks(
            rows.map((row, index) => ({
              trackKey: trackKeyOf(row.bvid, row.cid),
              bvid: row.bvid,
              cid: row.cid,
              page: index + 1,
              title: row.title,
              durationSeconds: 0,
              eventId: event.id,
              sourceIndex: 0,
              sourceLabel: "离线缓存",
              sourceUrl: "",
              setlistMatch: null,
            })),
          );
          return;
        }
        setResolveError("视频信息解析失败，暂时无法缓存");
        setTracks([]);
        return;
      }
      const queue = buildQueue(event.id, sources, event.data.setlist);
      setTracks(queue);
      // 详情页渲染后预热第一首：点「播放现场音频」时服务端缓存已就绪
      const first = queue[0];
      if (first !== undefined) {
        void getSettings()
          .then((settings) => prewarmTrack(first.bvid, first.cid, settings.audioQuality))
          .catch(() => prewarmTrack(first.bvid, first.cid, "high"));
      }
    })();
  }, [event, biliLinks]);

  useEffect(() => {
    if (cachedOnly || tracks === null || tracks.length === 0) return;
    let cancelled = false;
    void listCached(event.id)
      .then((rows) => {
        if (cancelled) return;
        setStatus((prev) => {
          const next = { ...prev };
          for (const row of rows) next[row.key] = { kind: "cached" };
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [cachedOnly, event.id, tracks]);

  const cacheOne = async (track: Track) => {
    const key = audioCacheKey(track.bvid, track.cid);
    setStatus((prev) => ({ ...prev, [key]: { kind: "caching", received: 0 } }));
    try {
      await cacheTrack(
        { bvid: track.bvid, cid: track.cid, title: track.title, eventId: track.eventId },
        {
          onProgress: (received, total) =>
            setStatus((prev) => ({ ...prev, [key]: { kind: "caching", received, total: total ?? undefined } })),
        },
      );
      setStatus((prev) => ({ ...prev, [key]: { kind: "cached" } }));
    } catch (error) {
      let message = "缓存失败，请重试";
      if (error instanceof Error || error instanceof DOMException) {
        if (error.message === PLAYBACK_HAS_PRIORITY) message = "播放优先，暂停后可缓存";
        else if (error.message === "audio_too_large") message = "音频超过 256 MiB，仍可在线播放";
        else if (error.name === "QuotaExceededError") message = "设备存储空间不足";
      }
      setStatus((prev) => ({ ...prev, [key]: { kind: "absent", message } }));
    }
  };

  const removeOne = async (track: Track) => {
    const key = audioCacheKey(track.bvid, track.cid);
    await deleteTrack(key).catch(() => undefined);
    setStatus((prev) => ({ ...prev, [key]: { kind: "absent" } }));
    if (cachedOnly) {
      // 离线回退列表只有缓存行：删除后该行无从再播，直接从可见列表移除
      setTracks((prev) => prev?.filter((item) => item.trackKey !== track.trackKey) ?? null);
    }
  };

  const playCached = (index: number) => {
    if (tracks === null) return;
    playFrom(event, tracks, index);
    navigate("/player");
  };

  const cacheAll = async () => {
    if (tracks === null) return;
    for (const track of tracks) {
      const key = audioCacheKey(track.bvid, track.cid);
      const kind = status[key]?.kind ?? "absent";
      if (kind !== "absent") continue;
      await cacheOne(track);
    }
  };

  if (biliLinks.length === 0) return null;
  return (
    <section id="event-tracks" tabIndex={-1} className="scroll-mt-[calc(env(safe-area-inset-top)+56px)] lg:scroll-mt-4">

      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-headline text-ink">曲目与缓存</h2>
        {tracks !== null && tracks.length > 0 ? (
          <Button variant="plain" onClick={() => void cacheAll()} disabled={!online}>
            整场缓存
          </Button>
        ) : null}
      </div>
      {tracks === null ? (
        <p className="text-sm text-ink-2">正在解析视频信息…</p>
      ) : (
        <>
          {resolveError !== null ? <p className="mb-2 text-sm text-ink-2">{resolveError}</p> : null}
          {tracks.length === 0 ? (
            // 解析失败且无缓存时错误提示已在上方，不再重复「没有可缓存的曲目」
            resolveError === null ? <p className="text-sm text-ink-2">没有可缓存的曲目</p> : null
          ) : (
            <ul className="[&>li+li]:hairline-t rounded-card bg-surface">
              {tracks.map((track, index) => {
                const key = audioCacheKey(track.bvid, track.cid);
                const row = status[key] ?? { kind: "absent" as const };
                const blocked = !online && row.kind !== "cached";
                return (
                  <li
                    key={track.trackKey}
                    className={`flex min-h-11 items-center gap-3 px-4 text-sm ${blocked ? "opacity-50" : ""}`}
                  >
                    {row.kind === "cached" ? (
                      <button
                        type="button"
                        aria-label={`播放 ${track.title}`}
                        onClick={() => playCached(index)}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="min-w-0 flex-1 truncate">{track.title}</span>
                        <span className="shrink-0 rounded-full bg-accent-wash px-2 py-0.5 text-caption font-medium text-accent-text">
                          已缓存
                        </span>
                      </button>
                    ) : (
                      <div className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                        <span className="min-w-0 flex-1 truncate">{track.title}</span>
                        {blocked ? (
                          <Badge tone="neutral">需联网</Badge>
                        ) : row.kind === "caching" ? (
                          <span className="shrink-0 text-xs text-ink-2">
                            {row.total !== undefined && row.total > 0
                              ? `${Math.floor((row.received / row.total) * 100)}%`
                              : formatBytes(row.received)}
                          </span>
                        ) : row.message !== undefined ? (
                          <span role="status" className="shrink-0 text-xs text-ink-2">{row.message}</span>
                        ) : null}
                      </div>
                    )}
                    {row.kind === "cached" ? (
                      <Button
                        variant="plain"
                        aria-label={`删除 ${track.title}`}
                        className="min-h-11 min-w-11 px-2 text-lg"
                        onClick={() => void removeOne(track)}
                      >
                        <span aria-hidden="true">🗑️</span>
                      </Button>
                    ) : (
                      <Button
                        variant="plain"
                        aria-label={`缓存 ${track.title}`}
                        className="min-h-11 min-w-11 px-2 text-lg"
                        onClick={() => void cacheOne(track)}
                        disabled={row.kind === "caching" || !online}
                      >
                        <span aria-hidden="true">⬇️</span>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
