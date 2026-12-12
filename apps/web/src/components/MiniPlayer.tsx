import { Link } from "react-router";
import { useIsDesktop } from "../app/useIsDesktop";
import { coverColors } from "../lib/cover";
import { useCoverUrl } from "../lib/coverCache";
import { setlistMatchLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";
import { BackwardEnd, ForwardEnd, Pause, Play } from "./icons";

export function MiniPlayer() {
  const desktop = useIsDesktop();
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const playing = usePlayerStore((s) => s.playing);
  const loading = usePlayerStore((s) => s.loading);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const toggle = usePlayerStore((s) => s.toggle);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);

  const track = queue[currentIndex];
  const coverUrl = useCoverUrl(track?.coverPic);
  if (track === undefined) return null;
  const [from, to] = coverColors(track.eventId);
  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  return (
    <div
      data-testid="mini-player"
      className={`fixed right-0 z-30 material-bar hairline-t rise-in ${desktop ? "bottom-0 left-60" : "left-0"}`}
      style={desktop ? undefined : { bottom: "calc(49px + env(safe-area-inset-bottom))" }}
    >
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-line">
        <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <div className={`mx-auto flex h-14 items-center gap-3 px-4 ${desktop ? "max-w-[840px] px-6" : ""}`}>
        <div
          aria-hidden="true"
          className="h-10 w-10 shrink-0 overflow-hidden rounded-lg"
          style={{ background: `linear-gradient(140deg, ${from}, ${to})` }}
        >
          {coverUrl !== null ? <img src={coverUrl} alt="" className="h-full w-full object-cover" /> : null}
        </div>
        <Link to="/player" className="min-w-0 flex-1">
          <p className="truncate text-headline text-ink">{loading ? "加载中…" : track.title}</p>
          <p className="truncate text-footnote text-ink-2">
            {track.setlistMatch ? setlistMatchLabel(track.setlistMatch) : track.sourceLabel}
          </p>
        </Link>
        <button type="button" aria-label="上一首" onClick={prev} className="flex h-11 w-11 items-center justify-center text-ink">
          <BackwardEnd size={20} />
        </button>
        <button
          type="button"
          aria-label={playing ? "暂停" : "播放"}
          onClick={toggle}
          className="flex h-11 w-11 items-center justify-center text-ink"
        >
          {playing ? <Pause size={26} /> : <Play size={26} />}
        </button>
        <button type="button" aria-label="下一首" onClick={next} className="flex h-11 w-11 items-center justify-center text-ink">
          <ForwardEnd size={20} />
        </button>
      </div>
    </div>
  );
}
