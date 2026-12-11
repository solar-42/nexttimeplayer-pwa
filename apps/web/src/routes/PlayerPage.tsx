import { useEffect } from "react";
import { Link } from "react-router";
import { EmptyState } from "../components/EmptyState";
import { LyricsPanel } from "../components/LyricsPanel";
import { coverColors } from "../lib/cover";
import { getSettings } from "../lib/db";
import { formatClock, setlistMatchLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";

export function PlayerPage() {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const playing = usePlayerStore((s) => s.playing);
  const loading = usePlayerStore((s) => s.loading);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const error = usePlayerStore((s) => s.error);
  const eventId = usePlayerStore((s) => s.eventId);
  const eventTitle = usePlayerStore((s) => s.eventTitle);
  const toggle = usePlayerStore((s) => s.toggle);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);
  const seek = usePlayerStore((s) => s.seek);
  const retry = usePlayerStore((s) => s.retry);
  const playTrackAt = usePlayerStore((s) => s.playTrackAt);
  const retryLastEvent = usePlayerStore((s) => s.retryLastEvent);
  const lastEventBiliUrl = usePlayerStore((s) => s.lastEventBiliUrl);

  useEffect(() => {
    let cancelled = false;
    let sentinel: WakeLockSentinel | null = null;
    void getSettings()
      .then((settings) => {
        if (cancelled || !settings.wakeLock) return;
        if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
        void navigator.wakeLock
          .request("screen")
          .then((lock) => {
            if (cancelled) {
              void lock.release().catch(() => undefined);
              return;
            }
            sentinel = lock;
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (sentinel !== null) void sentinel.release().catch(() => undefined);
    };
  }, []);

  const track = queue[currentIndex];
  if (track === undefined) {
    if (loading) {
      return <EmptyState title="正在准备播放" hint="正在解析 B站 视频信息…" />;
    }
    if (error !== null) {
      return (
        <article className="space-y-4">
          <header className="flex items-center gap-3">
            <Link
              to={eventId !== null ? `/events/${eventId}` : "/events"}
              className="shrink-0 text-sm text-accent"
            >
              ← 返回演出
            </Link>
            <span className="truncate text-sm text-ink-2">{eventTitle}</span>
          </header>
          <section className="space-y-3 rounded-xl border border-line bg-surface p-4 text-center text-sm">
            <p className="text-accent">{error}</p>
            <button type="button" onClick={retryLastEvent} className="min-h-11 rounded-lg border border-line px-3 py-1.5">
              重试
            </button>
            {lastEventBiliUrl !== null ? (
              <a href={lastEventBiliUrl} target="_blank" rel="noreferrer" className="block text-accent">
                在 B站 看原视频 ↗
              </a>
            ) : null}
          </section>
        </article>
      );
    }
    return <EmptyState title="还没有播放队列" hint="打开演出的详情页，点击「播放整场」" />;
  }
  const [from, to] = coverColors(track.eventId);
  const seekValue = duration > 0 ? Math.min(position, duration) : 0;
  return (
    <article className="space-y-8">
      <header className="flex items-center gap-3">
        <Link to={eventId !== null ? `/events/${eventId}` : "/events"} className="shrink-0 text-sm text-accent">
          ← 返回演出
        </Link>
        <span className="truncate text-sm text-ink-2">{eventTitle}</span>
      </header>
      <div
        aria-hidden="true"
        className="mx-auto aspect-square w-56 rounded-2xl border border-line shadow-lg"
        style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
      />
      <section className="space-y-2 text-center">
        <h1 className="font-serif-cn text-xl font-bold">{track.title}</h1>
        <p className="text-sm text-ink-2">
          {track.setlistMatch ? setlistMatchLabel(track.setlistMatch) : track.sourceLabel}
        </p>
        {loading ? (
          <p role="status" className="flex items-center justify-center gap-2 text-xs text-accent">
            <span
              aria-hidden="true"
              className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent"
            />
            缓冲中…
          </p>
        ) : null}
      </section>
      <LyricsPanel track={track} />
      {error !== null ? (
        <section className="space-y-2 rounded-xl border border-line bg-surface p-3 text-center text-sm">
          <p className="text-accent">{error}</p>
          <button type="button" onClick={retry} className="min-h-11 rounded-lg border border-line px-3 py-1.5">
            重试
          </button>
        </section>
      ) : null}
      <section className="space-y-1">
        <input
          type="range"
          aria-label="拖动进度"
          min={0}
          max={duration > 0 ? duration : 0}
          step={1}
          value={seekValue}
          onChange={(e) => seek(Number(e.currentTarget.value))}
          className="w-full accent-[color:var(--ntp-accent)]"
        />
        <div className="flex justify-between text-xs text-ink-2">
          <span>{formatClock(position)}</span>
          <span>{formatClock(duration)}</span>
        </div>
      </section>
      <section className="flex items-center justify-center gap-6">
        <button type="button" aria-label="上一首" onClick={prev} className="min-h-11 min-w-11 text-xl">
          ⏮
        </button>
        <button
          type="button"
          aria-label={playing ? "暂停" : "播放"}
          onClick={toggle}
          className="rounded-full bg-accent px-6 py-3 text-lg text-on-accent"
        >
          {playing ? "⏸" : "▶"}
        </button>
        <button type="button" aria-label="下一首" onClick={next} className="min-h-11 min-w-11 text-xl">
          ⏭
        </button>
      </section>
      <a
        href={track.sourceUrl}
        target="_blank"
        rel="noreferrer"
        className="block text-center text-sm text-accent"
      >
        在 B站 看原视频 ↗
      </a>
      <section>
        <h2 className="mb-2 font-serif-cn text-lg font-bold">播放队列</h2>
        <ol className="space-y-1">
          {queue.map((item, index) => (
            <li key={`${item.trackKey}:${index}`}>
              <button
                type="button"
                onClick={() => playTrackAt(index)}
                className={
                  index === currentIndex
                    ? "w-full rounded-lg bg-surface px-3 py-2 text-left text-sm text-accent"
                    : "w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface"
                }
              >
                <span className="mr-2 inline-block w-6 text-right text-xs text-ink-2">{index + 1}</span>
                {item.title}
                {item.setlistMatch ? (
                  <span className="ml-2 text-xs text-ink-2">歌单第 {item.setlistMatch.position} 首</span>
                ) : null}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
