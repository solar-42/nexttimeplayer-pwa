import type { ReactNode } from "react";

export function InsetGroup({
  title,
  action,
  children,
  className = "",
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      {title !== undefined ? (
        <div className="mb-2 flex items-center justify-between gap-3 px-1">
          <h2 className="text-footnote text-ink-2">{title}</h2>
          {action}
        </div>
      ) : null}
      <div className="overflow-hidden rounded-card bg-surface [&>*+*]:hairline-t">{children}</div>
    </section>
  );
}
