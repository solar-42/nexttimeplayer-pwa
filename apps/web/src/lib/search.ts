import type { EventRecord } from "@nexttimeplayer/shared";
import Fuse from "fuse.js";

export function buildSearchIndex(events: EventRecord[]): Fuse<EventRecord> {
  return new Fuse(events, {
    threshold: 0.35,
    keys: [
      { name: "data.title", weight: 3 },
      { name: "data.setlist.parts.title", weight: 2 },
      { name: "data.location.venue", weight: 1.5 },
      { name: "data.location.city", weight: 1.5 },
      { name: "data.location.region", weight: 1 },
      { name: "data.originalType", weight: 1 },
    ],
  });
}

export function searchEvents(fuse: Fuse<EventRecord>, query: string, limit = 30): EventRecord[] {
  const q = query.trim();
  if (q.length === 0) return [];
  return fuse.search(q, { limit }).map((hit) => hit.item);
}
