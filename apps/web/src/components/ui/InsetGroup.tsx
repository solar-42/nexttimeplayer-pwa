import type { ReactNode } from "react";

export function InsetGroup({
  title,
  children,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      {title !== undefined ? (
        <h2 className="mb-2 px-4 text-footnote text-ink-2">{title}</h2>
      ) : null}
      <div className="overflow-hidden rounded-xl bg-surface [&>*+*]:hairline-t">{children}</div>
    </section>
  );
}
