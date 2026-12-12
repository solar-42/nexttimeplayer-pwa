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
      className="fixed inset-x-2 z-40 rounded-[18px] bg-surface shadow-[0_8px_28px_rgba(0,0,0,0.12)]"
      style={{ bottom: "calc(env(safe-area-inset-bottom) + 8px)" }}
    >
      <ul className="flex px-1.5 py-1.5">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex h-[54px] flex-col items-center justify-center gap-0.5 rounded-[14px] text-caption2 ${
                  isActive ? "bg-accent-wash font-semibold text-accent-text" : "text-ink-2"
                }`
              }
            >
              <Icon size={20} />
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
