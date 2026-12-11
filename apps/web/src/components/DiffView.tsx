import { diffLines, fieldLabel } from "../lib/contribution/diff";
import type { CorrectionChangeLine } from "../lib/contribution/prTemplate";

interface DiffViewProps {
  scenario: "correction" | "video";
  changes: CorrectionChangeLine[];
  link?: { label: string; url: string } | null;
}

export function DiffView({ scenario, changes, link }: DiffViewProps) {
  if (scenario === "video") {
    if (link === undefined || link === null) return null;
    return (
      <ul className="space-y-2 text-sm">
        <li className="rounded-lg border border-line bg-surface px-3 py-2">
          <span className="mr-2 rounded bg-line px-1.5 py-0.5 text-xs text-ink-2">新增</span>
          {`${link.label} · ${link.url}`}
        </li>
      </ul>
    );
  }
  return (
    <ul className="space-y-2 text-sm">
      {changes.map((change) => (
        <li key={change.path} className="rounded-lg border border-line bg-surface px-3 py-2">
          <p className="mb-1 font-medium">{fieldLabel(change.path)}</p>
          <ul>
            {diffLines(change.before, change.after).map((line, index) => {
              const prefix = line.type === "removed" ? "- " : line.type === "added" ? "+ " : "· ";
              const body = line.text === "" ? "（空）" : line.text;
              return (
                <li
                  key={`${change.path}-${index}`}
                  className={
                    line.type === "removed"
                      ? "text-ink-2 line-through"
                      : line.type === "added"
                        ? "text-accent-text"
                        : "text-ink-2"
                  }
                >
                  {`${prefix}${body}`}
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}
