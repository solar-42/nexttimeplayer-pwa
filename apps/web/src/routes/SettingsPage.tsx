import { useCatalogStore } from "../lib/catalogStore";

export function SettingsPage() {
  const sync = useCatalogStore((s) => s.sync);
  const checkUpdates = useCatalogStore((s) => s.checkUpdates);
  const formatTime = (ts: number | null) =>
    ts === null ? "从未" : new Date(ts).toLocaleString("zh-CN", { hour12: false });

  return (
    <div className="space-y-6">
      <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <h2 className="font-serif-cn text-lg font-bold">资料库</h2>
        <p className="text-sm text-ink-2">
          版本：{sync.releaseVersion !== null ? `r${sync.releaseVersion}` : "未同步"} · 上次同步：
          {formatTime(sync.lastSyncedAt)}
        </p>
        {sync.error ? <p className="text-sm text-accent">最近错误：{sync.error}</p> : null}
        <button
          type="button"
          onClick={() => void checkUpdates(true)}
          disabled={sync.running}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {sync.running ? "检查中…" : "检查更新"}
        </button>
      </section>
      <section className="space-y-1 rounded-xl border border-line bg-surface p-4 text-sm text-ink-2">
        <h2 className="font-serif-cn text-lg font-bold text-ink">关于</h2>
        <p>演出资料来自 fddm 公共资料库（CC BY 4.0），整理者：蛋黄猫、Ray。</p>
        <p>B站 视频版权归原作者所有；本应用仅做个人流式收听，不在服务端存储或再分发。</p>
      </section>
    </div>
  );
}
