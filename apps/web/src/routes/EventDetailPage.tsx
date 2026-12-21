import type { EventRecord } from "@nexttimeplayer/shared";
import { Link, useNavigate, useParams } from "react-router";
import { useIsDesktop } from "../app/useIsDesktop";
import { ContributionPanel } from "../components/ContributionPanel";
import { EmptyState } from "../components/EmptyState";
import { EventTracks } from "../components/EventTracks";
import { FavoriteToggleButton } from "../components/FavoriteButton";
import { LinkList } from "../components/LinkList";
import { NavBar } from "../components/NavBar";
import { SetlistPanel } from "../components/SetlistPanel";
import { Skeleton } from "../components/Skeleton";
import { ChevronLeft, Download, Play } from "../components/icons";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
import { isBilibiliUrl } from "../lib/bili";
import { useCatalogStore } from "../lib/catalogStore";
import { coverColors } from "../lib/cover";
import { useEventCoverUrl } from "../lib/eventCover";
import { formatEventDate, performanceTypeLabel, setlistStatusLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";

export function EventDetailPage() {
  const { id } = useParams();
  const event = useCatalogStore((s) => (id ? s.events.find((e) => e.id === id) : undefined));
  const ready = useCatalogStore((s) => s.ready);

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
  return <EventDetail event={event} />;
}

function EventDetail({ event }: { event: EventRecord }) {
  const desktop = useIsDesktop();
  const playEvent = usePlayerStore((s) => s.playEvent);
  const playerLoading = usePlayerStore((s) => s.loading);
  const navigate = useNavigate();
  const coverUrl = useEventCoverUrl(event);

  const { data } = event;
  const hasBiliVideo = data.links.some((link) => isBilibiliUrl(link.url));
  const jumpToTracks = () => {
    const section = document.getElementById("event-tracks");
    if (section === null) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    section.focus({ preventScroll: true });
  };
  const [from, to] = coverColors(event.id);
  const typeLabel = performanceTypeLabel(data.performanceType);
  const backHeader = desktop ? (
    <div>
      <Link to="/events" className="inline-flex items-center gap-0.5 text-subhead text-accent-text">
        <ChevronLeft size={17} />
        现场
      </Link>
    </div>
  ) : (
    <NavBar back={{ to: "/events", label: "现场" }} />
  );

  return (
    <article className="space-y-6">
      {backHeader}
      <div
        data-testid="event-hero"
        className="relative aspect-[16/10] overflow-hidden rounded-[24px] bg-fill lg:aspect-[21/9] lg:rounded-[26px]"
      >
        <div aria-hidden="true" className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }} />
        {coverUrl !== null ? (
          <img data-testid="event-cover" src={coverUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : null}
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent" />
        {typeLabel !== "" ? (
          <span className="absolute right-4 top-4 rounded-full bg-[#FAF7F2]/90 px-3 py-1 text-caption font-semibold text-[#232019]">
            {typeLabel}
          </span>
        ) : null}
      </div>
      <header className="space-y-2">
        <h1 className="font-display text-[30px] font-bold leading-[1.28] text-ink lg:text-[42px] lg:leading-[1.24]">
          {data.title}
        </h1>
        <p className="text-footnote text-ink-2">
          {formatEventDate(data.time.date)} · {typeLabel} · {data.originalType}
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
      <div className="flex gap-2 sm:gap-3">
        <FavoriteToggleButton
          eventId={event.id}
          className="min-h-12 min-w-0 flex-1 whitespace-nowrap !px-1 text-callout lg:flex-none lg:min-w-32 lg:!px-6"
        />
        {hasBiliVideo ? (
          <>
            <Button
              variant="tinted"
              aria-label="缓存现场音频"
              onClick={jumpToTracks}
              className="min-h-12 min-w-0 flex-1 whitespace-nowrap !px-1 text-callout lg:flex-none lg:min-w-44 lg:!px-6"
            >
              <Download size={17} />
              缓存
            </Button>
            <Button
              variant="filled"
              aria-label="播放现场音频"
              disabled={playerLoading}
              onClick={() => {
                void playEvent(event);
                navigate("/player");
              }}
              className="min-h-12 min-w-0 flex-[1.15] whitespace-nowrap !px-1 text-callout lg:flex-none lg:min-w-44 lg:!px-6"
            >
              <Play size={17} />
              播放
            </Button>
          </>
        ) : null}
      </div>
      <InsetGroup
        title="歌单"
        action={
          data.setlist.length > 0 ? (
            <span className="text-footnote text-ink-3">{setlistStatusLabel(data.setlistStatus)}</span>
          ) : undefined
        }
      >
        <div className="px-4 py-3">
          <SetlistPanel entries={data.setlist} status={data.setlistStatus} />
        </div>
      </InsetGroup>
      <EventTracks event={event} />
      <InsetGroup title="现场视频">
        <div className="px-4 py-3">
          <LinkList links={data.links} />
        </div>
      </InsetGroup>
      <ContributionPanel event={event} />
      <p className="px-1 text-footnote text-ink-3">
        记录 revision {event.revision} · 更新于 {event.updatedAt.slice(0, 10)}
      </p>
    </article>
  );
}
