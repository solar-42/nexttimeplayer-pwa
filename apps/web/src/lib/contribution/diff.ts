export type DiffLineType = "same" | "removed" | "added";

export interface DiffLine {
  type: DiffLineType;
  text: string;
}

const FIELD_LABELS: Record<string, string> = {
  "/data/title": "标题",
  "/data/time/date": "日期",
  "/data/location/city": "城市",
  "/data/location/region": "地区",
  "/data/location/venue": "场馆",
  "/data/location/address": "地址",
  "/data/links": "视频链接",
};

export function fieldLabel(path: string): string {
  return FIELD_LABELS[path] ?? path;
}

function splitLines(value: string | null): string[] {
  if (value === null || value === "") return [];
  return value.split("\n");
}

function at(table: number[][], i: number, j: number): number {
  return table[i]?.[j] ?? 0;
}

export function diffLines(before: string | null, after: string | null): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const row = dp[i];
      if (row === undefined) continue;
      row[j] = a[i] === b[j] ? at(dp, i + 1, j + 1) + 1 : Math.max(at(dp, i + 1, j), at(dp, i, j + 1));
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] ?? "" });
      i += 1;
      j += 1;
    } else if (at(dp, i + 1, j) >= at(dp, i, j + 1)) {
      out.push({ type: "removed", text: a[i] ?? "" });
      i += 1;
    } else {
      out.push({ type: "added", text: b[j] ?? "" });
      j += 1;
    }
  }
  while (i < a.length) {
    out.push({ type: "removed", text: a[i] ?? "" });
    i += 1;
  }
  while (j < b.length) {
    out.push({ type: "added", text: b[j] ?? "" });
    j += 1;
  }
  return out;
}
