import { useMemo, useState } from "react";
import { EventCard } from "../components/EventCard";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { SearchBox } from "../components/SearchBox";
import { EventListSkeleton } from "../components/Skeleton";
import { getSearchIndex, useCatalogStore } from "../lib/catalogStore";
import { useOnline } from "../lib/network";
import { searchEvents } from "../lib/search";

export function HomePage() {
  const events = useCatalogStore((s) => s.events);
  const ready = useCatalogStore((s) => s.ready);
  const sync = useCatalogStore((s) => s.sync);
  const [query, setQuery] = useState("");
  const online = useOnline();

  const results = useMemo(() => {
    const fuse = getSearchIndex();
    return fuse && query.trim() ? searchEvents(fuse, query, 20) : [];
  }, [query, events]);

  const recent = events.slice(0, 6);

  return (
    <div className="space-y-6">
      <PageHeader title="NextTimePlayer" />
      <SearchBox value={query} onChange={setQuery} />
      {sync.error && events.length > 0 ? (
        <p className="text-sm text-accent">资料库同步失败：{sync.error}（当前显示本地缓存内容）</p>
      ) : null}
      {!ready ? (
        <EventListSkeleton />
      ) : events.length === 0 ? (
        !online ? (
          <EmptyState title="需要联网完成资料同步" hint="首次使用需联网同步演出资料库；已缓存的音频仍可离线播放" />
        ) : sync.error ? (
          <EmptyState title="资料库同步失败" hint={sync.error} />
        ) : (
          <EmptyState title="资料库为空" hint="请检查网络后到设置页手动更新" />
        )
      ) : query.trim() ? (
        results.length === 0 ? (
          <EmptyState title="没有匹配的演出" hint="换个关键词试试：城市、场馆或歌名" />
        ) : (
          <div className="space-y-3">
            {results.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        )
      ) : (
        <>
          <h2 className="font-serif-cn text-xl font-bold">最近演出</h2>
          <div className="space-y-3">
            {recent.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
