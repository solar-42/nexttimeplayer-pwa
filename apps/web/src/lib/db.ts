import type { PublicRecord } from "@nexttimeplayer/shared";
import Dexie, { type EntityTable } from "dexie";

export interface SyncMeta {
  id: 1;
  datasetId: string;
  releaseVersion: number | null;
  stateSha256: string | null;
  lastCheckedAt: number | null;
  lastSyncedAt: number | null;
  lastError: string | null;
}

export type AccentId = "sage" | "salt" | "rose" | "apricot" | "caramel" | "wisteria";

export interface SettingRow {
  id: 1;
  theme: "system" | "light" | "dark";
  accent: AccentId;
  biliCookie: string | null;
  audioQuality: "high" | "low";
  autoCacheOnWifi: boolean;
  wakeLock: boolean;
}

export interface AudioCacheMeta {
  key: string;
  bvid: string;
  cid: string;
  title: string;
  eventId: string;
  bytes: number;
  cachedAt: number;
}

export interface LyricsCacheRow {
  key: string;
  bvid: string;
  cid: string;
  lan: string;
  body: Array<{ from: number; to: number; content: string }>;
  fetchedAt: number;
}

export interface FavoriteRow {
  eventId: string;
  favoritedAt: number;
}

export interface ContributionRow {
  id?: number;
  recordId: string;
  branch: string;
  prUrl: string;
  prNumber: number;
  status: string;
  channel: "github" | "bot";
  title: string;
  targetRevision: number;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_SYNC_META: SyncMeta = {
  id: 1,
  datasetId: "fddm",
  releaseVersion: null,
  stateSha256: null,
  lastCheckedAt: null,
  lastSyncedAt: null,
  lastError: null,
};

export const DEFAULT_SETTINGS: SettingRow = {
  id: 1,
  theme: "system",
  accent: "sage",
  biliCookie: null,
  audioQuality: "high",
  autoCacheOnWifi: true,
  wakeLock: false,
};

export async function getSettings(): Promise<SettingRow> {
  // 旧版本写入的设置行没有 accent 字段，统一用默认值兜底
  const row = await db.settings.get(1);
  return row ? { ...DEFAULT_SETTINGS, ...row } : DEFAULT_SETTINGS;
}

export class NtpDB extends Dexie {
  records!: EntityTable<PublicRecord, "id">;
  staging!: EntityTable<PublicRecord, "id">;
  syncMeta!: EntityTable<SyncMeta, "id">;
  settings!: EntityTable<SettingRow, "id">;
  audioCache!: EntityTable<AudioCacheMeta, "key">;
  lyricsCache!: EntityTable<LyricsCacheRow, "key">;
  contributions!: EntityTable<ContributionRow, "id">;
  favorites!: EntityTable<FavoriteRow, "eventId">;

  constructor(name = "nexttimeplayer") {
    super(name);
    this.version(1).stores({
      records: "id, kind",
      staging: "id",
      syncMeta: "id",
      settings: "id",
      audioCache: "key, eventId",
      lyricsCache: "key",
      contributions: "++id, recordId",
    });
    this.version(2).stores({
      favorites: "eventId, favoritedAt",
    });
  }
}

export const db = new NtpDB();

export async function getSyncMeta(): Promise<SyncMeta> {
  return (await db.syncMeta.get(1)) ?? DEFAULT_SYNC_META;
}
