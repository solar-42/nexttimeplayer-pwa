import type { SetlistEntry } from "@nexttimeplayer/shared";
import { setlistStatusLabel } from "../lib/format";

export function SetlistPanel({ entries, status }: { entries: SetlistEntry[]; status: string }) {
  if (entries.length === 0) {
    return <p className="text-sm text-ink-2">暂无歌单记录（状态：{setlistStatusLabel(status)}）</p>;
  }
  const sections = new Map<string, SetlistEntry[]>();
  for (const entry of entries) {
    const bucket = sections.get(entry.section) ?? [];
    bucket.push(entry);
    sections.set(entry.section, bucket);
  }
  return (
    <div className="space-y-4">
      {[...sections.entries()].map(([section, items]) => (
        <div key={section}>
          {section !== "main" ? <p className="mb-2 text-xs font-medium uppercase text-ink-2">{section}</p> : null}
          <ol className="space-y-1.5">
            {[...items]
              .sort((a, b) => a.position - b.position)
              .map((entry) => (
                <li key={entry.id} className="flex gap-3 text-sm">
                  <span className="w-6 shrink-0 text-right text-ink-2">{entry.position}</span>
                  <span>
                    {entry.parts.map((p) => p.title).join(" + ")}
                    {entry.note ? `（${entry.note}）` : ""}
                  </span>
                </li>
              ))}
          </ol>
        </div>
      ))}
      <p className="text-xs text-ink-2">歌单完整度：{setlistStatusLabel(status)}</p>
    </div>
  );
}
