import { useNavigate, useParams } from "react-router";
import { ContributionPanel } from "../components/ContributionPanel";
import { EmptyState } from "../components/EmptyState";
import { EventTracks } from "../components/EventTracks";
import { LinkList } from "../components/LinkList";
import { PageHeader } from "../components/PageHeader";
import { SetlistPanel } from "../components/SetlistPanel";
import { Skeleton } from "../components/Skeleton";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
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
    <article className="space-y-5">
      <PageHeader title={data.title} back={{ to: "/events", label: "时间轴" }} />
      <header className="space-y-1 px-1">
        <p className="text-footnote text-ink-2">
          {formatEventDate(data.time.date)} · {performanceTypeLabel(data.performanceType)} · {data.originalType}
        </p>
        <p className="text-footnote text-ink-2">
          {[
            ...new Set(
              [data.location.region, data.location.city, data.location.venue, data.location.address].filter(
                (value): value is string => Boolean(value),
              ),
            ),
          ].join(" · ") || "地点未知"}
        </p>
      </header>
      <InsetGroup title="歌单">
        <div className="px-4 py-3">
          <SetlistPanel entries={data.setlist} status={data.setlistStatus} />
        </div>
      </InsetGroup>
      <InsetGroup title="现场视频">
        <div className="space-y-3 px-4 py-3">
          {hasBiliVideo ? (
            <Button
              variant="filled"
              disabled={playerLoading}
              onClick={() => {
                void playEvent(event);
                navigate("/player");
              }}
            >
              播放整场
            </Button>
          ) : null}
          <LinkList links={data.links} />
        </div>
      </InsetGroup>
      <ContributionPanel event={event} />
      <EventTracks event={event} />
      <p className="px-1 text-footnote text-ink-2">
        记录 revision {event.revision} · 更新于 {event.updatedAt.slice(0, 10)}
      </p>
    </article>
  );
}
