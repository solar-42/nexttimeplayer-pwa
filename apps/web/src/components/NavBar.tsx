import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronLeft } from "./icons";

export function NavBar({
  back,
  title,
  actions,
}: {
  back: { to: string; label: string };
  title?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="sticky top-0 z-20 -mx-4 material-bar hairline-b" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex h-11 items-center gap-2 px-2">
        <Link
          to={back.to}
          className="flex min-h-11 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-subhead text-accent-text"
        >
          <ChevronLeft size={18} />
          <span>{back.label}</span>
        </Link>
        {title !== undefined && title !== "" ? (
          <h1 className="min-w-0 flex-1 truncate text-headline font-semibold text-ink">{title}</h1>
        ) : (
          <span className="flex-1" />
        )}
        {actions !== undefined ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
    </div>
  );
}
