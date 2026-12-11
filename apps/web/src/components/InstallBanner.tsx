import { useInstallPrompt } from "../lib/installPrompt";

export function InstallBanner() {
  const { canInstall, install, dismiss } = useInstallPrompt();
  if (!canInstall) return null;
  return (
    <div className="border-b border-line bg-surface px-4 py-2">
      <div className="mx-auto flex max-w-3xl items-center gap-3 text-sm">
        <span className="flex-1">安装到桌面，离线也能听现场录音</span>
        <button
          type="button"
          onClick={() => void install()}
          className="min-h-11 rounded-full bg-accent px-4 py-2 text-sm font-medium text-on-accent"
        >
          安装
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="暂不安装"
          className="min-h-11 rounded-lg px-2 py-2 text-sm text-ink-2"
        >
          稍后
        </button>
      </div>
    </div>
  );
}
