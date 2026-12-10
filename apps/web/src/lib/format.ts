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
