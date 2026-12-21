import { useEffect, useMemo, useState } from "react";
import { EventRow } from "../components/EventRow";
import { EmptyState } from "../components/EmptyState";
import { InstallBanner } from "../components/InstallBanner";
import { PageHeader } from "../components/PageHeader";
import { EventListSkeleton } from "../components/Skeleton";
import { InsetGroup } from "../components/ui/InsetGroup";
import { SearchField } from "../components/ui/SearchField";
import { getSearchIndex, useCatalogStore } from "../lib/catalogStore";
import { useFavoritesStore } from "../lib/favorites";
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

  const favorites = useFavoritesStore((s) => s.favorites);
  const loadFavorites = useFavoritesStore((s) => s.load);
  useEffect(() => {
    void loadFavorites();
  }, [loadFavorites]);
  // 按收藏时间倒序（store 已排序）；已不在资料库中的收藏跳过
  const favoriteEvents = useMemo(() => {
    const byId = new Map(events.map((event) => [event.id, event]));
    return favorites.flatMap((f) => {
      const event = byId.get(f.eventId);
      return event === undefined ? [] : [event];
    });
  }, [events, favorites]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="回忆"
        subtitle="由于时间与地域的关系，我们再见不会超过三十次"
        actions={
          <div className="w-full lg:w-[300px]">
            <SearchField value={query} onChange={setQuery} />
          </div>
        }
      />
      <InstallBanner />
      {sync.error && events.length > 0 ? (
        <p className="px-1 text-footnote text-danger">资料库同步失败：{sync.error}（当前显示本地缓存内容）</p>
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
          <InsetGroup>
            {results.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </InsetGroup>
        )
      ) : (
        <>
          <InsetGroup title="最近演出">
            {recent.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </InsetGroup>
          <InsetGroup title="我的收藏">
            {favoriteEvents.length === 0 ? (
              <p className="px-4 py-3 text-subhead text-ink-2">还没有收藏，在演出页点星标收藏</p>
            ) : (
              favoriteEvents.map((event) => <EventRow key={event.id} event={event} />)
            )}
          </InsetGroup>
        </>
      )}
    </div>
  );
}
