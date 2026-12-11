import type { ReactElement } from "react";
import { Link, NavLink } from "react-router";
import { useCatalogStore } from "../lib/catalogStore";
import { CatMark, Gearshape, HandRaised, House, MusicNoteList, type IconProps } from "./icons";

const ITEMS: Array<{ to: string; label: string; icon: (props: IconProps) => ReactElement }> = [
  { to: "/", label: "首页", icon: House },
  { to: "/events", label: "时间轴", icon: MusicNoteList },
  { to: "/me/contributions", label: "贡献", icon: HandRaised },
  { to: "/settings", label: "设置", icon: Gearshape },
];

export function DesktopSidebar() {
  const sync = useCatalogStore((s) => s.sync);
  return (
    <aside
      aria-label="侧边栏"
      className="fixed inset-y-0 left-0 z-40 flex w-60 flex-col material-bar hairline-r px-3 pb-3"
      style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}
    >
      <Link to="/" className="flex items-center gap-2 px-2 py-1 text-headline font-semibold text-ink">
        <CatMark size={16} className="text-accent" />
        NextTimePlayer
      </Link>
      <nav aria-label="主导航" className="mt-4 flex flex-col gap-0.5">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-body ${
                isActive ? "bg-fill font-semibold text-ink" : "text-ink"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={20} className={isActive ? "text-accent" : "text-ink-2"} />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto px-2.5 text-footnote text-ink-2">
        {sync.running
          ? "同步中…"
          : sync.releaseVersion !== null
            ? `资料库 r${sync.releaseVersion}`
            : "未同步"}
      </div>
    </aside>
  );
}
