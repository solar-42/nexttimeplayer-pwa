import type { SetlistEntry } from "@nexttimeplayer/shared";
import { setlistStatusLabel } from "../lib/format";

export function SetlistPanel({ entries, status }: { entries: SetlistEntry[]; status: string }) {
  if (entries.length === 0) {
    return <p className="text-subhead text-ink-2">暂无歌单记录（状态：{setlistStatusLabel(status)}）</p>;
  }
  const sections = new Map<string, SetlistEntry[]>();
  for (const entry of entries) {
    const bucket = sections.get(entry.section) ?? [];
    bucket.push(entry);
    sections.set(entry.section, bucket);
  }
  return (
    <div className="space-y-3">
      {[...sections.entries()].map(([section, items]) => (
        <div key={section}>
          {section !== "main" ? (
            <p className="mb-1 text-caption uppercase text-ink-2">{section}</p>
          ) : null}
          <ol className="[&>li+li]:hairline-t">
            {[...items]
              .sort((a, b) => a.position - b.position)
              .map((entry) => (
                <li key={entry.id} className="flex min-h-11 items-center gap-3 py-1.5 text-body text-ink">
                  <span className="tabular w-6 shrink-0 text-right text-footnote text-ink-2">{entry.position}</span>
                  <span className="min-w-0">
                    {entry.parts.map((p) => p.title).join(" + ")}
                    {entry.note ? `（${entry.note}）` : ""}
                  </span>
                </li>
              ))}
          </ol>
        </div>
      ))}
      <p className="text-footnote text-ink-2">歌单完整度：{setlistStatusLabel(status)}</p>
    </div>
  );
}
