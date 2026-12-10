import { eventRecordSchema, type EventRecord } from "@nexttimeplayer/shared";
import type Fuse from "fuse.js";
import { create } from "zustand";
import { DEFAULT_SYNC_META, db, getSyncMeta } from "./db";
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
  const rows = await db.records.where("kind").equals("event").toArray();
  const events: EventRecord[] = [];
  for (const row of rows) {
    const parsed = eventRecordSchema.safeParse(row);
    if (parsed.success) events.push(parsed.data);
    else console.warn(`跳过非法演出记录 ${row.id}：${parsed.error.issues[0]?.message ?? "schema 校验失败"}`);
  }
  events.sort((a, b) => (b.data.time.date ?? "").localeCompare(a.data.time.date ?? ""));
  searchIndex = buildSearchIndex(events);
  return events;
}

export const useCatalogStore = create<CatalogState>((set, get) => ({
  ready: false,
  events: [],
  sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },

  async load() {
    const meta = await getSyncMeta().catch(() => DEFAULT_SYNC_META);
    let events: EventRecord[] = [];
    try {
      events = await loadEventsFromDb();
    } catch (error) {
      console.error("读取本地资料库失败", error);
    }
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
    else await get().checkUpdates(false);
  },

  async checkUpdates(force = false) {
    set((state) => ({ sync: { ...state.sync, running: true } }));
    let outcome: SyncOutcome;
    try {
      outcome = await syncNow({ force });
    } catch (error) {
      outcome = { status: "error", releaseVersion: null, error: error instanceof Error ? error.message : String(error) };
    }
    try {
      const meta = await getSyncMeta();
      if (outcome.status === "updated") {
        set({ events: await loadEventsFromDb() });
      }
      set({
        sync: {
          releaseVersion: meta.releaseVersion,
          lastSyncedAt: meta.lastSyncedAt,
          error: outcome.status === "error" ? (outcome.error ?? "同步失败") : null,
          running: false,
        },
      });
    } catch (error) {
      set((state) => ({
        sync: { ...state.sync, running: false, error: error instanceof Error ? error.message : String(error) },
      }));
    }
  },
}));
