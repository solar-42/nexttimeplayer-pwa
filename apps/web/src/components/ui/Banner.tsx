import type { ReactNode } from "react";

export function Banner({
  icon,
  children,
  actions,
  role,
  className = "",
}: {
  icon?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  role?: "status" | "alert";
  className?: string;
}) {
  return (
    <div role={role} className={`flex items-center gap-3 rounded-card bg-surface px-4 py-2.5 rise-in ${className}`}>
      {icon !== undefined ? (
        <span aria-hidden="true" className="flex shrink-0 text-accent">
          {icon}
        </span>
      ) : null}
      <div className="min-w-0 flex-1 text-subhead text-ink">{children}</div>
      {actions !== undefined ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
