import type { ReactNode } from "react";
import { ChevronRight } from "../icons";

export function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="relative flex min-h-11 items-center">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className="appearance-none bg-transparent py-2 pr-6 text-right text-body text-ink focus:outline-none"
      >
        {children}
      </select>
      <ChevronRight size={15} className="pointer-events-none absolute right-1 rotate-90 text-ink-3" />
    </label>
  );
}
