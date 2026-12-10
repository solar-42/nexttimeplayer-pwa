import type { EventRecord, Track } from "@nexttimeplayer/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { audioCacheKey, cacheTrack, deleteTrack, listCached } from "../lib/audioCache";
import { biliApi, isBilibiliUrl } from "../lib/bili";
import { formatBytes } from "../lib/format";
import { buildQueue, type BiliSource } from "../lib/matching";
import { useOnline } from "../lib/network";

type RowStatus =
  | { kind: "cached" }
  | { kind: "caching"; received: number; total?: number }
  | { kind: "absent" };

export function EventTracks({ event }: { event: EventRecord }) {
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [status, setStatus] = useState<Record<string, RowStatus>>({});
  const online = useOnline();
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
        setResolveError("视频信息解析失败，暂时无法缓存");
        setTracks([]);
        return;
      }
      setTracks(buildQueue(event.id, sources, event.data.setlist));
    })();
  }, [event, biliLinks]);

  useEffect(() => {
    if (tracks === null || tracks.length === 0) return;
    let cancelled = false;
    void listCached(event.id).then((rows) => {
      if (cancelled) return;
      setStatus((prev) => {
        const next = { ...prev };
        for (const row of rows) next[row.key] = { kind: "cached" };
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [event.id, tracks]);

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
    } catch {
      setStatus((prev) => ({ ...prev, [key]: { kind: "absent" } }));
    }
  };

  const removeOne = async (track: Track) => {
    const key = audioCacheKey(track.bvid, track.cid);
    await deleteTrack(key);
    setStatus((prev) => ({ ...prev, [key]: { kind: "absent" } }));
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
    <section>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="font-serif-cn text-lg font-bold">曲目与缓存</h2>
        {tracks !== null && tracks.length > 0 ? (
          <button
            type="button"
            onClick={() => void cacheAll()}
            disabled={!online}
            className="min-h-11 rounded-full border border-line px-4 text-sm disabled:opacity-50"
          >
            整场缓存
          </button>
        ) : null}
      </div>
      {tracks === null ? (
        <p className="text-sm text-ink-2">正在解析视频信息…</p>
      ) : resolveError !== null ? (
        <p className="text-sm text-ink-2">{resolveError}</p>
      ) : tracks.length === 0 ? (
        <p className="text-sm text-ink-2">没有可缓存的曲目</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {tracks.map((track) => {
            const key = audioCacheKey(track.bvid, track.cid);
            const row = status[key] ?? { kind: "absent" as const };
            const blocked = !online && row.kind !== "cached";
            return (
              <li
                key={track.trackKey}
                className={`flex min-h-11 items-center gap-3 px-4 py-2 text-sm ${blocked ? "opacity-50" : ""}`}
              >
                <span className="flex-1 truncate">{track.title}</span>
                {row.kind === "cached" ? (
                  <span className="text-xs text-ink-2">已缓存</span>
                ) : blocked ? (
                  <span className="rounded-full bg-line px-2 py-0.5 text-xs text-ink-2">需联网</span>
                ) : row.kind === "caching" ? (
                  <span className="text-xs text-ink-2">
                    {row.total !== undefined && row.total > 0
                      ? `${Math.floor((row.received / row.total) * 100)}%`
                      : formatBytes(row.received)}
                  </span>
                ) : null}
                {row.kind === "cached" ? (
                  <button type="button" onClick={() => void removeOne(track)} className="min-h-11 px-2 text-xs text-ink-2">
                    删除
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void cacheOne(track)}
                    disabled={row.kind === "caching" || !online}
                    className="min-h-11 px-2 text-xs text-accent disabled:opacity-50"
                  >
                    缓存
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
