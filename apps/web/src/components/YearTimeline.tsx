import type { EventRecord } from "@nexttimeplayer/shared";
import { yearOf } from "../lib/format";
import { EventCard } from "./EventCard";

export function YearTimeline({ events }: { events: EventRecord[] }) {
  const groups = new Map<string, EventRecord[]>();
  for (const event of events) {
    const year = yearOf(event.data.time.date);
    const bucket = groups.get(year) ?? [];
    bucket.push(event);
    groups.set(year, bucket);
  }
  const years = [...groups.keys()].sort((a, b) => b.localeCompare(a));
  return (
    <div className="space-y-8">
      {years.map((year) => (
        <section key={year}>
          <h2 className="mb-3 font-serif-cn text-xl font-bold">{year}</h2>
          <div className="space-y-3">
            {(groups.get(year) ?? []).map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
