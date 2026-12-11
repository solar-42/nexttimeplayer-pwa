import type { ReactNode } from "react";

export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  className = "",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex min-h-11 items-center gap-3 px-4 py-2.5 ${className}`}>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="truncate text-headline text-ink">{title}</div>
        {subtitle !== undefined ? (
          <div className="mt-0.5 truncate text-footnote text-ink-2">{subtitle}</div>
        ) : null}
      </div>
      {trailing}
    </div>
  );
}
