import type { BiliSubtitleTrack } from "@nexttimeplayer/shared";
import { biliApi } from "./bili";
import { db } from "./db";

export interface LyricLine {
  from: number;
  to: number;
  content: string;
}

export interface SubtitleTrackRef {
  lan: string;
  lanDoc: string;
}

export type LyricsResult =
  | { status: "ok"; lan: string; lines: LyricLine[]; tracks: SubtitleTrackRef[]; source: "cache" | "network" }
  | { status: "none"; reason: "no-tracks" | "maybe-login" | "error"; tracks: SubtitleTrackRef[] };

const PREF_KEY = "ntp.lyricTrackPref.v1";
const PREF_LIMIT = 200;

export function pickSubtitleTrack(tracks: BiliSubtitleTrack[], preferredLan: string | null): BiliSubtitleTrack | null {
  if (tracks.length === 0) return null;
  if (preferredLan !== null) {
    const preferred = tracks.find((t) => t.lan === preferredLan);
    if (preferred !== undefined) return preferred;
  }
  return (
    tracks.find((t) => t.lan === "ai-zh") ??
    tracks.find((t) => t.lan === "zh-CN") ??
    tracks.find((t) => t.lan.startsWith("zh-")) ??
    tracks[0] ??
    null
  );
}

export function getPreferredLan(bvid: string, cid: string): string | null {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw === null) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    const value = map[`${bvid}:${cid}`];
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

export function rememberPreferredLan(bvid: string, cid: string, lan: string): void {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    const map = raw === null ? {} : (JSON.parse(raw) as Record<string, string>);
    const key = `${bvid}:${cid}`;
    delete map[key];
    map[key] = lan;
    const trimmed = Object.fromEntries(Object.entries(map).slice(-PREF_LIMIT));
    localStorage.setItem(PREF_KEY, JSON.stringify(trimmed));
  } catch {
    // 偏好属增强项，存储不可用时放弃
  }
}

export interface LoadLyricsInput {
  bvid: string;
  cid: string;
  cookie: string | null;
  lan?: string;
  force?: boolean;
}

export async function loadLyrics(input: LoadLyricsInput): Promise<LyricsResult> {
  const { bvid, cid, cookie } = input;
  const force = input.force ?? false;
  const preferred = input.lan ?? getPreferredLan(bvid, cid);
  if (!force && input.lan === undefined && preferred !== null) {
    const cached = await db.lyricsCache.get(`${bvid}:${cid}:${preferred}`).catch(() => undefined);
    if (cached !== undefined) {
      return { status: "ok", lan: cached.lan, lines: cached.body, tracks: [], source: "cache" };
    }
  }
  let tracks: BiliSubtitleTrack[];
  try {
    tracks = (await biliApi.subtitles(bvid, cid, cookie)).subtitles;
  } catch {
    return { status: "none", reason: "error", tracks: [] };
  }
  const list = tracks.map((t) => ({ lan: t.lan, lanDoc: t.lanDoc }));
  if (tracks.length === 0) {
    const hasCookie = cookie !== null && cookie !== "";
    return { status: "none", reason: hasCookie ? "maybe-login" : "no-tracks", tracks: [] };
  }
  const manual = input.lan === undefined ? null : tracks.find((t) => t.lan === input.lan);
  const chosen = manual ?? pickSubtitleTrack(tracks, preferred);
  if (chosen === null) return { status: "none", reason: "no-tracks", tracks: list };
  const key = `${bvid}:${cid}:${chosen.lan}`;
  if (!force) {
    const cached = await db.lyricsCache.get(key).catch(() => undefined);
    if (cached !== undefined) {
      return { status: "ok", lan: chosen.lan, lines: cached.body, tracks: list, source: "cache" };
    }
  }
  let body: LyricLine[];
  try {
    body = (await biliApi.subtitle(chosen.url)).body;
  } catch {
    return { status: "none", reason: "error", tracks: list };
  }
  const lines = [...body].sort((a, b) => a.from - b.from);
  await db.lyricsCache
    .put({ key, bvid, cid, lan: chosen.lan, body: lines, fetchedAt: Date.now() })
    .catch(() => undefined);
  return { status: "ok", lan: chosen.lan, lines, tracks: list, source: "network" };
}
