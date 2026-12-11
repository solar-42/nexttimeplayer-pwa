import { useOnline } from "../lib/network";

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="border-b border-line bg-surface px-4 py-2 text-center text-sm text-accent">
      离线模式
    </div>
  );
}
