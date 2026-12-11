import { Link, useNavigate, useParams } from "react-router";
import { ContributionPanel } from "../components/ContributionPanel";
import { EmptyState } from "../components/EmptyState";
import { EventTracks } from "../components/EventTracks";
import { LinkList } from "../components/LinkList";
import { SetlistPanel } from "../components/SetlistPanel";
import { Skeleton } from "../components/Skeleton";
import { isBilibiliUrl } from "../lib/bili";
import { useCatalogStore } from "../lib/catalogStore";
import { formatEventDate, performanceTypeLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";

export function EventDetailPage() {
  const { id } = useParams();
  const event = useCatalogStore((s) => (id ? s.events.find((e) => e.id === id) : undefined));
  const ready = useCatalogStore((s) => s.ready);
  const playEvent = usePlayerStore((s) => s.playEvent);
  const playerLoading = usePlayerStore((s) => s.loading);
  const navigate = useNavigate();

  if (!ready) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">正在加载演出详情…</span>
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }
  if (!event) {
    return <EmptyState title="未找到该演出" hint="可能已合并或移除，请从列表重新进入" />;
  }
  const { data } = event;
  const hasBiliVideo = data.links.some((link) => isBilibiliUrl(link.url));
  return (
    <article className="space-y-6">
      <header className="space-y-2">
        <Link to="/events" className="text-sm text-accent">
          ← 返回时间轴
        </Link>
        <h1 className="font-serif-cn text-2xl font-bold leading-snug">{data.title}</h1>
        <p className="text-sm text-ink-2">
          {formatEventDate(data.time.date)} · {performanceTypeLabel(data.performanceType)} · {data.originalType}
        </p>
        <p className="text-sm text-ink-2">
          {[data.location.region, data.location.city, data.location.venue, data.location.address]
            .filter(Boolean)
            .join(" · ") || "地点未知"}
        </p>
      </header>
      <section>
        <h2 className="mb-2 font-serif-cn text-lg font-bold">歌单</h2>
        <SetlistPanel entries={data.setlist} status={data.setlistStatus} />
      </section>
      <section>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="font-serif-cn text-lg font-bold">现场视频</h2>
          {hasBiliVideo ? (
            <button
              type="button"
              disabled={playerLoading}
              onClick={() => {
                void playEvent(event);
                navigate("/player");
              }}
              className="min-h-11 rounded-full bg-accent px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-50"
            >
              播放整场
            </button>
          ) : null}
        </div>
        <LinkList links={data.links} />
      </section>
      <ContributionPanel event={event} />
      <EventTracks event={event} />
      <p className="text-xs text-ink-2">
        记录 revision {event.revision} · 更新于 {event.updatedAt.slice(0, 10)}
      </p>
    </article>
  );
}
