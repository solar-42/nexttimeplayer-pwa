import type { ReactNode } from "react";

const TONES = {
  info: "bg-info",
  success: "bg-success",
  danger: "bg-danger",
  neutral: "bg-ink-3",
} as const;

export type BadgeTone = keyof typeof TONES;

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      data-tone={tone}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-fill px-2 py-0.5 text-caption font-medium text-ink"
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${TONES[tone]}`} />
      {children}
    </span>
  );
}
