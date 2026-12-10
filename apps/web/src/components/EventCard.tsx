import type { EventRecord } from "@nexttimeplayer/shared";
import { Link } from "react-router";
import { formatEventDate, performanceTypeLabel } from "../lib/format";

export function EventCard({ event }: { event: EventRecord }) {
  const { data } = event;
  const place = [data.location.city, data.location.venue].filter(Boolean).join(" · ");
  return (
    <Link
      to={`/events/${event.id}`}
      className="block rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent"
    >
      <p className="text-xs text-ink-2">
        {formatEventDate(data.time.date)} · {performanceTypeLabel(data.performanceType)}
      </p>
      <h3 className="mt-1 font-serif-cn text-base font-semibold leading-snug">{data.title}</h3>
      {place ? <p className="mt-1 text-sm text-ink-2">{place}</p> : null}
    </Link>
  );
}
