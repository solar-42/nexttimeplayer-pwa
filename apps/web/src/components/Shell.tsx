import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useCatalogStore } from "../lib/catalogStore";
import { MiniPlayer } from "./MiniPlayer";
import { OfflineBanner } from "./OfflineBanner";
import { UpdateBanner } from "./UpdateBanner";

const navClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? "font-medium text-accent" : "text-ink-2";

export function Shell({ children }: { children: ReactNode }) {
  const sync = useCatalogStore((s) => s.sync);
  const { pathname } = useLocation();
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <nav className="mx-auto flex max-w-3xl items-center gap-5 p-4">
          <Link to="/" className="font-serif-cn text-lg font-bold">
            NextTimePlayer
          </Link>
          <NavLink to="/events" className={navClass}>
            全部演出
          </NavLink>
          <NavLink to="/me/contributions" className={navClass}>
            我的贡献
          </NavLink>
          <NavLink to="/settings" className={navClass}>
            设置
          </NavLink>
          <span className="ml-auto text-xs text-ink-2">
            {sync.running
              ? "同步中…"
              : sync.releaseVersion !== null
                ? `资料库 r${sync.releaseVersion}`
                : "未同步"}
          </span>
        </nav>
      </header>
      <OfflineBanner />
      <UpdateBanner />
      <div className="mx-auto max-w-3xl p-4 pb-24">{children}</div>
      {pathname === "/player" ? null : <MiniPlayer />}
    </div>
  );
}
