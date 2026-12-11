import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { DesktopSidebar } from "../components/DesktopSidebar";
import { InstallBanner } from "../components/InstallBanner";
import { MiniPlayer } from "../components/MiniPlayer";
import { MobileTabBar } from "../components/MobileTabBar";
import { OfflineBanner } from "../components/OfflineBanner";
import { UpdateBanner } from "../components/UpdateBanner";
import { usePlayerStore } from "../lib/playerStore";
import { useIsDesktop } from "./useIsDesktop";

export function AppChrome({ children }: { children: ReactNode }) {
  const desktop = useIsDesktop();
  const { pathname } = useLocation();
  const isPlayer = pathname === "/player";
  const wide = isPlayer;
  const hasTrack = usePlayerStore((s) => s.queue[s.currentIndex] !== undefined);
  return (
    <div className={`min-h-dvh ${desktop ? "pl-60" : ""}`}>
      <a
        href="#main-content"
        onClick={() => {
          document.getElementById("main-content")?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-ink"
      >
        跳到主要内容
      </a>
      {desktop ? <DesktopSidebar /> : null}
      <div
        className={`mx-auto w-full ${
          desktop ? `px-6 pb-4 pt-4 ${wide ? "max-w-[1040px]" : "max-w-[840px]"}` : "px-4"
        }`}
      >
        {desktop ? <div id="page-header-slot" /> : null}
        <div className="space-y-2 pt-2">
          <OfflineBanner />
          <InstallBanner />
          <UpdateBanner />
        </div>
        <main
          id="main-content"
          tabIndex={-1}
          className={
            desktop
              ? wide
                ? "pb-[calc(env(safe-area-inset-bottom)+24px)] pt-3"
                : "pb-24 pt-3"
              : isPlayer
                ? "pb-[calc(env(safe-area-inset-bottom)+16px)]"
                : hasTrack
                  ? "pb-[calc(49px+56px+env(safe-area-inset-bottom)+16px)]"
                  : "pb-[calc(49px+env(safe-area-inset-bottom)+16px)]"
          }
        >
          {children}
        </main>
      </div>
      {isPlayer ? null : <MiniPlayer />}
      {desktop || isPlayer ? null : <MobileTabBar />}
    </div>
  );
}
