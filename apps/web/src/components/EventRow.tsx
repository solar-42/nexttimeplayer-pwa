import type { EventRecord } from "@nexttimeplayer/shared";
import { Link } from "react-router";
import { coverColors } from "../lib/cover";
import { formatEventDate, performanceTypeLabel } from "../lib/format";
import { FavoriteStarButton } from "./FavoriteButton";
import { ChevronRight } from "./icons";

export function EventRow({ event }: { event: EventRecord }) {
  const { data } = event;
  const [from, to] = coverColors(event.id);
  const subtitle = [
    formatEventDate(data.time.date),
    performanceTypeLabel(data.performanceType),
    data.location.city,
    data.location.venue,
  ]
    .filter((value): value is string => Boolean(value))
    .join(" · ");
  return (
    <div className="flex items-center pr-1 transition-colors duration-150 hover:bg-fill">
      <Link
        to={`/events/${event.id}`}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2.5 active:bg-fill"
      >
        <span
          aria-hidden="true"
          data-testid="event-artwork"
          className="h-11 w-11 shrink-0 rounded-control"
          style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-headline text-ink">{data.title}</span>
          {subtitle !== "" ? <span className="mt-0.5 block truncate text-footnote text-ink-2">{subtitle}</span> : null}
        </span>
        <ChevronRight size={15} className="shrink-0 text-ink-3" />
      </Link>
      <FavoriteStarButton eventId={event.id} title={data.title} />
    </div>
  );
}
