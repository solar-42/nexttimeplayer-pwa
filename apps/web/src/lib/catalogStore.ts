import type { EventRecord, PublicRecord } from "@nexttimeplayer/shared";
import type Fuse from "fuse.js";
import { create } from "zustand";
import { db, getSyncMeta } from "./db";
import { buildSearchIndex } from "./search";
import { syncNow, type SyncOutcome } from "./sync";

interface SyncView {
  releaseVersion: number | null;
  lastSyncedAt: number | null;
  error: string | null;
  running: boolean;
}

interface CatalogState {
  ready: boolean;
  events: EventRecord[];
  sync: SyncView;
  load: () => Promise<void>;
  checkUpdates: (force?: boolean) => Promise<void>;
}

let searchIndex: Fuse<EventRecord> | null = null;

export function getSearchIndex(): Fuse<EventRecord> | null {
  return searchIndex;
}

async function loadEventsFromDb(): Promise<EventRecord[]> {
  const rows = (await db.records.where("kind").equals("event").toArray()) as PublicRecord[];
  const events = rows as unknown as EventRecord[];
  events.sort((a, b) => (b.data.time.date ?? "").localeCompare(a.data.time.date ?? ""));
  searchIndex = buildSearchIndex(events);
  return events;
}

export const useCatalogStore = create<CatalogState>((set, get) => ({
  ready: false,
  events: [],
  sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },

  async load() {
    const meta = await getSyncMeta();
    const events = await loadEventsFromDb();
    set({
      events,
      ready: true,
      sync: {
        releaseVersion: meta.releaseVersion,
        lastSyncedAt: meta.lastSyncedAt,
        error: meta.lastError,
        running: false,
      },
    });
    if (events.length === 0) await get().checkUpdates(true);
  },

  async checkUpdates(force = false) {
    set((state) => ({ sync: { ...state.sync, running: true } }));
    const outcome: SyncOutcome = await syncNow({ force });
    const meta = await getSyncMeta();
    if (outcome.status === "updated") {
      const events = await loadEventsFromDb();
      set({ events });
    }
    set({
      sync: {
        releaseVersion: meta.releaseVersion,
        lastSyncedAt: meta.lastSyncedAt,
        error: outcome.status === "error" ? (outcome.error ?? "同步失败") : null,
        running: false,
      },
    });
  },
}));
