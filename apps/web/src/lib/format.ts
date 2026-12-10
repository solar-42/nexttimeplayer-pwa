import type { TrackSetlistMatch } from "@nexttimeplayer/shared";

const PERFORMANCE_TYPE_LABELS: Record<string, string> = {
  festival: "音乐节",
  commercial_gala: "商业晚会",
  concert: "专场",
};

const SETLIST_STATUS_LABELS: Record<string, string> = {
  partial: "部分曲目",
  unknown: "未知",
  complete: "完整",
};

export const performanceTypeLabel = (t: string): string => PERFORMANCE_TYPE_LABELS[t] ?? t;
export const setlistStatusLabel = (s: string): string => SETLIST_STATUS_LABELS[s] ?? s;

export function formatEventDate(date: string | null): string {
  if (!date) return "日期未知";
  const [y, m, d] = date.split("-");
  if (!m) return y ?? date;
  if (!d) return `${y}.${m}`;
  return `${y}.${m}.${d}`;
}

export function yearOf(date: string | null): string {
  return date?.slice(0, 4) ?? "未知";
}

export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export function setlistMatchLabel(match: TrackSetlistMatch): string {
  return match.isAlternate
    ? `另一版本 · 歌单第 ${match.position} 首`
    : `歌单第 ${match.position} 首 · ${match.songTitle}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}
