import { useEffect, useState } from "react";
import { setupServiceWorker, type UpdateHandle } from "../lib/pwa";

export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  const [handle, setHandle] = useState<UpdateHandle | null>(null);
  useEffect(() => {
    const next = setupServiceWorker({ onUpdateReady: () => setReady(true) });
    setHandle(next);
    return () => next.dispose();
  }, []);
  if (!ready) return null;
  return (
    <div role="status" className="border-b border-line bg-accent/10 px-4 py-2 text-center text-sm">
      有新版本，
      <button
        type="button"
        onClick={() => handle?.applyUpdate()}
        className="min-h-11 px-1 font-medium text-accent underline"
      >
        点击刷新
      </button>
    </div>
  );
}
