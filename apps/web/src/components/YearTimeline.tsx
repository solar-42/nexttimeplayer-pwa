import type { EventRecord } from "@nexttimeplayer/shared";
import { yearOf } from "../lib/format";
import { EventRow } from "./EventRow";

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
    <div className="space-y-5">
      {years.map((year) => (
        <section key={year}>
          <h2 className="mb-2 px-4 text-footnote text-ink-2">{year}</h2>
          <div className="overflow-hidden rounded-card bg-surface [&>*+*]:hairline-t">
            {(groups.get(year) ?? []).map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
