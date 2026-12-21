import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { useIsDesktop } from "../app/useIsDesktop";
import { ChevronLeft } from "./icons";
import { NavBar } from "./NavBar";

export function PageHeader({
  title,
  subtitle,
  back,
  actions,
}: {
  title: string;
  subtitle?: string;
  back?: { to: string; label: string };
  actions?: ReactNode;
}) {
  const desktop = useIsDesktop();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setSlot(document.getElementById("page-header-slot"));
  }, [desktop]);

  if (desktop) {
    const row = (
      <header className="flex items-center gap-3 py-2">
        {back !== undefined ? (
          <Link
            to={back.to}
            className="flex shrink-0 items-center gap-0.5 text-subhead text-accent-text"
          >
            <ChevronLeft size={17} />
            {back.label}
          </Link>
        ) : null}
        <div className="min-w-0 flex-1">
          <h1 className="font-display truncate text-[34px] font-bold leading-[1.2] text-ink">{title}</h1>
          {subtitle !== undefined ? <p className="truncate text-subhead text-ink-2">{subtitle}</p> : null}
        </div>
        {actions !== undefined ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
    );
    return slot !== null ? createPortal(row, slot) : row;
  }

  if (back !== undefined) {
    return <NavBar back={back} title={title} actions={actions} />;
  }

  return (
    <header className="pb-4 pt-2">
      <h1 className="font-display text-large-title text-ink">{title}</h1>
      {subtitle !== undefined ? <p className="mt-1 text-subhead text-ink-2">{subtitle}</p> : null}
      {actions !== undefined ? <div className="mt-3">{actions}</div> : null}
    </header>
  );
}
