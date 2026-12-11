import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useCatalogStore } from "../lib/catalogStore";
import { InstallBanner } from "./InstallBanner";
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
      <a
        href="#main-content"
        onClick={() => {
          document.getElementById("main-content")?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-ink"
      >
        跳到主要内容
      </a>
      <header className="border-b border-line bg-surface">
        <nav aria-label="主导航" className="mx-auto flex max-w-3xl items-center gap-5 p-4">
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
      <InstallBanner />
      <UpdateBanner />
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl p-4 pb-24">
        {children}
      </main>
      {pathname === "/player" ? null : <MiniPlayer />}
    </div>
  );
}
