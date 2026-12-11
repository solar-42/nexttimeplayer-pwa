import type { ReactElement } from "react";
import { NavLink } from "react-router";
import { Gearshape, HandRaised, House, MusicNoteList, type IconProps } from "./icons";

const ITEMS: Array<{ to: string; label: string; icon: (props: IconProps) => ReactElement }> = [
  { to: "/", label: "首页", icon: House },
  { to: "/events", label: "时间轴", icon: MusicNoteList },
  { to: "/me/contributions", label: "贡献", icon: HandRaised },
  { to: "/settings", label: "设置", icon: Gearshape },
];

export function MobileTabBar() {
  return (
    <nav
      aria-label="主导航"
      data-testid="mobile-tab-bar"
      className="fixed inset-x-0 bottom-0 z-40 material-bar hairline-t"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="flex h-[49px]">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex h-full flex-col items-center justify-center gap-0.5 text-caption2 ${
                  isActive ? "text-accent-text" : "text-ink-2"
                }`
              }
            >
              <Icon size={24} />
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
