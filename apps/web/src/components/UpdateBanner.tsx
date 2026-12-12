import { useEffect, useState } from "react";
import { setupServiceWorker, type UpdateHandle } from "../lib/pwa";
import { Banner } from "./ui/Banner";

export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [handle, setHandle] = useState<UpdateHandle | null>(null);
  useEffect(() => {
    const next = setupServiceWorker({ onUpdateReady: () => setReady(true) });
    setHandle(next);
    return () => next.dispose();
  }, []);
  if (!ready || dismissed) return null;
  return (
    <Banner role="status">
      <span>有新版本，</span>
      <button
        type="button"
        onClick={() => handle?.applyUpdate()}
        className="inline-flex min-h-11 items-center px-1 font-semibold text-accent-text underline"
      >
        点击刷新
      </button>
      <button
        type="button"
        aria-label="关闭更新提示"
        onClick={() => setDismissed(true)}
        className="inline-flex min-h-11 items-center px-1 text-ink-2"
      >
        关闭
      </button>
    </Banner>
  );
}
