import { Link, useParams } from "react-router";
import { EmptyState } from "../components/EmptyState";
import { LinkList } from "../components/LinkList";
import { SetlistPanel } from "../components/SetlistPanel";
import { useCatalogStore } from "../lib/catalogStore";
import { formatEventDate, performanceTypeLabel } from "../lib/format";

export function EventDetailPage() {
  const { id } = useParams();
  const event = useCatalogStore((s) => (id ? s.events.find((e) => e.id === id) : undefined));

  if (!event) {
    return <EmptyState title="未找到该演出" hint="可能已合并或移除，请从列表重新进入" />;
  }
  const { data } = event;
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
        <h2 className="mb-2 font-serif-cn text-lg font-bold">现场视频</h2>
        <LinkList links={data.links} />
      </section>
      <p className="text-xs text-ink-2">
        记录 revision {event.revision} · 更新于 {event.updatedAt.slice(0, 10)}
      </p>
    </article>
  );
}
