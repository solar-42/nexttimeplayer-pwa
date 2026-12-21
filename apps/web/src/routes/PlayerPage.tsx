import { useEffect } from "react";
import { Link } from "react-router";
import { EmptyState } from "../components/EmptyState";
import { LyricsPanel } from "../components/LyricsPanel";
import { NavBar } from "../components/NavBar";
import { BackwardEnd, ChevronLeft, ForwardEnd, Pause, Play, SpeakerWave, ArrowUpRight } from "../components/icons";
import { Button } from "../components/ui/Button";
import { useIsDesktop } from "../app/useIsDesktop";
import { coverColors } from "../lib/cover";
import { useCoverUrl } from "../lib/coverCache";
import { getSettings } from "../lib/db";
import { formatClock, setlistMatchLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";

export function PlayerPage() {
  const desktop = useIsDesktop();
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const playing = usePlayerStore((s) => s.playing);
  const loading = usePlayerStore((s) => s.loading);
  const recoveryPercent = usePlayerStore((s) => s.recoveryPercent);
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

  const backHref = eventId !== null ? `/events/${eventId}` : "/events";
  const backHeader = desktop ? (
    <Link to={backHref} className="inline-flex items-center gap-0.5 text-subhead text-accent-text">
      <ChevronLeft size={17} />
      返回演出
    </Link>
  ) : (
    <NavBar back={{ to: backHref, label: "返回演出" }} />
  );

  const track = queue[currentIndex];
  const coverUrl = useCoverUrl(track?.coverPic);
  if (track === undefined) {
    if (loading) {
      return (
        <div className="space-y-4">
          {backHeader}
          <EmptyState title="正在准备播放" hint="正在解析 B站 视频信息…" />
        </div>
      );
    }
    if (error !== null) {
      return (
        <article className="space-y-4">
          {backHeader}
          <section className="space-y-3 rounded-card bg-surface p-4 text-center text-subhead">
            <p className="text-danger">{error}</p>
            <Button variant="tinted" onClick={retryLastEvent}>
              重试
            </Button>
            {lastEventBiliUrl !== null ? (
              <a href={lastEventBiliUrl} target="_blank" rel="noreferrer" className="block text-accent-text">
                在 B站 看原视频 ↗
              </a>
            ) : null}
          </section>
        </article>
      );
    }
    return (
      <div className="space-y-4">
        {backHeader}
        <EmptyState title="还没有播放队列" hint="打开演出的详情页，点击「播放」" />
      </div>
    );
  }

  const [from, to] = coverColors(track.eventId);
  const seekValue = duration > 0 ? Math.min(position, duration) : 0;
  return (
    <article className="space-y-8 player-enter">
      {backHeader}
      <span className="sr-only">{eventTitle}</span>
      <div className={desktop ? "grid grid-cols-[320px_minmax(0,1fr)] items-start gap-12" : "space-y-8"}>
        <div
          aria-hidden="true"
          className={`aspect-square overflow-hidden rounded-[24px] shadow-lg shadow-black/10 ${desktop ? "w-80" : "w-full"}`}
          style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
        >
          {coverUrl !== null ? (
            <img data-testid="track-cover" src={coverUrl} alt="" className="h-full w-full object-cover" />
          ) : null}
        </div>
        <div className="space-y-8">
          <section className="space-y-2">
            <h1 className="font-display text-[28px] font-bold leading-[1.3] text-ink lg:text-[30px]">{track.title}</h1>
            <p className="text-footnote text-ink-2">
              {track.setlistMatch ? setlistMatchLabel(track.setlistMatch) : track.sourceLabel}
            </p>
            {loading ? (
              <p role="status" className="flex items-center justify-center gap-2 text-footnote text-accent-text">
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent"
                />
                {recoveryPercent === null ? "缓冲中…" : `正在通过 Wi-Fi 缓存以恢复播放 · ${recoveryPercent}%`}
              </p>
            ) : null}
          </section>
          {error !== null ? (
            <section className="space-y-2 rounded-card bg-surface p-3 text-center text-subhead">
              <p className="text-danger">{error}</p>
              <Button variant="tinted" onClick={retry}>
                重试
              </Button>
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
              className="w-full accent-[color:var(--ntp-accent-fill)]"
            />
            <div className="tabular flex justify-between text-footnote text-ink-2">
              <span>{formatClock(position)}</span>
              <span>{formatClock(duration)}</span>
            </div>
          </section>
          <section className="flex items-center justify-center gap-6">
            <Button variant="plain" aria-label="上一首" onClick={prev} className="min-w-11 px-2">
              <BackwardEnd size={22} />
            </Button>
            <button
              type="button"
              aria-label={playing ? "暂停" : "播放"}
              onClick={toggle}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-fill text-on-accent transition-transform duration-100 ease-out active:scale-[0.97]"
            >
              {playing ? <Pause size={30} /> : <Play size={30} />}
            </button>
            <Button variant="plain" aria-label="下一首" onClick={next} className="min-w-11 px-2">
              <ForwardEnd size={22} />
            </Button>
          </section>
          <a
            href={track.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1 text-subhead text-accent-text"
          >
            在 B站 看原视频
            <ArrowUpRight size={15} />
          </a>
          <LyricsPanel track={track} />
          <InsetGroupQueue
            queue={queue}
            currentIndex={currentIndex}
            onSelect={playTrackAt}
          />
        </div>
      </div>
    </article>
  );
}

function InsetGroupQueue({
  queue,
  currentIndex,
  onSelect,
}: {
  queue: ReturnType<typeof usePlayerStore.getState>["queue"];
  currentIndex: number;
  onSelect: (index: number) => void;
}) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-headline text-ink">播放队列</h2>
      <ol className="overflow-hidden rounded-card bg-surface [&>li+li]:hairline-t">
        {queue.map((item, index) => (
          <li key={`${item.trackKey}:${index}`}>
            <button
              type="button"
              onClick={() => onSelect(index)}
              className={`flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-body ${
                index === currentIndex ? "bg-accent-wash text-accent-text" : "text-ink hover:bg-fill"
              }`}
            >
              <span className="tabular w-6 shrink-0 text-right text-footnote text-ink-2">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate">{item.title}</span>
              {item.setlistMatch ? (
                <span className="shrink-0 text-caption text-ink-2">歌单第 {item.setlistMatch.position} 首</span>
              ) : null}
              {index === currentIndex ? <SpeakerWave size={17} className="shrink-0" /> : null}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
