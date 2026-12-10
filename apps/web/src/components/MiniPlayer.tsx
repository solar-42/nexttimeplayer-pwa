import { Link } from "react-router";
import { coverColors } from "../lib/cover";
import { setlistMatchLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";

export function MiniPlayer() {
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
  if (track === undefined) return null;
  const [from, to] = coverColors(track.eventId);
  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-2">
        <div
          aria-hidden="true"
          className="h-10 w-10 shrink-0 rounded-lg"
          style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
        />
        <Link to="/player" className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{loading ? "加载中…" : track.title}</p>
          <p className="truncate text-xs text-ink-2">
            {track.setlistMatch ? setlistMatchLabel(track.setlistMatch) : track.sourceLabel}
          </p>
        </Link>
        <button type="button" aria-label="上一首" onClick={prev} className="min-h-11 min-w-11 p-2 text-ink-2">
          ⏮
        </button>
        <button
          type="button"
          aria-label={playing ? "暂停" : "播放"}
          onClick={toggle}
          className="min-h-11 min-w-11 p-2 text-lg"
        >
          {playing ? "⏸" : "▶"}
        </button>
        <button type="button" aria-label="下一首" onClick={next} className="min-h-11 min-w-11 p-2 text-ink-2">
          ⏭
        </button>
      </div>
      <div aria-hidden="true" className="h-0.5 bg-line">
        <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
