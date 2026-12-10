import { useEffect, useState } from "react";
import { useCatalogStore } from "../lib/catalogStore";
import { db, getSettings } from "../lib/db";

export function SettingsPage() {
  const sync = useCatalogStore((s) => s.sync);
  const checkUpdates = useCatalogStore((s) => s.checkUpdates);
  const formatTime = (ts: number | null) =>
    ts === null ? "从未" : new Date(ts).toLocaleString("zh-CN", { hour12: false });

  const [savedCookie, setSavedCookie] = useState<string | null>(null);
  const [cookieInput, setCookieInput] = useState("");
  const [wakeLock, setWakeLock] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void getSettings().then((row) => {
      setSavedCookie(row.biliCookie);
      setWakeLock(row.wakeLock);
    });
  }, []);

  const saveCookie = async () => {
    const value = cookieInput.trim();
    if (!value.includes("SESSDATA=")) {
      setMessage("Cookie 需包含 SESSDATA");
      return;
    }
    const current = await getSettings();
    await db.settings.put({ ...current, biliCookie: value });
    setSavedCookie(value);
    setCookieInput("");
    setMessage("已保存");
  };

  const clearCookie = async () => {
    const current = await getSettings();
    await db.settings.put({ ...current, biliCookie: null });
    setSavedCookie(null);
    setMessage(null);
  };

  const toggleWakeLock = async (checked: boolean) => {
    setWakeLock(checked);
    const current = await getSettings();
    await db.settings.put({ ...current, wakeLock: checked });
  };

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
      <section className="space-y-2 rounded-xl border border-line bg-surface p-4 text-sm">
        <h2 className="font-serif-cn text-lg font-bold">歌词与隐私</h2>
        <p className="text-ink-2">
          {savedCookie !== null ? `已保存（尾号 ${savedCookie.slice(-4)}）` : "未配置 Cookie"}
        </p>
        <input
          aria-label="B站 Cookie"
          value={cookieInput}
          onChange={(e) => setCookieInput(e.currentTarget.value)}
          placeholder="粘贴 B站 Cookie（需包含 SESSDATA）"
          className="min-h-11 w-full rounded-lg border border-line bg-surface px-3 py-2"
        />
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void saveCookie()}
            className="min-h-11 rounded-lg bg-accent px-4 text-sm font-medium text-white"
          >
            保存 Cookie
          </button>
          {savedCookie !== null ? (
            <button type="button" onClick={() => void clearCookie()} className="min-h-11 rounded-lg border border-line px-4">
              清除
            </button>
          ) : null}
        </div>
        {message !== null ? <p className="text-accent">{message}</p> : null}
        <p className="text-xs text-ink-2">
          Cookie 仅用于字幕请求，只发送至本站 Worker 的字幕接口（/api/bili/subtitles）；从不随贡献或统计上传；推荐自托管 Worker。
        </p>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={wakeLock} onChange={(e) => void toggleWakeLock(e.currentTarget.checked)} />
          歌词页保持屏幕常亮
        </label>
      </section>
      <section className="space-y-1 rounded-xl border border-line bg-surface p-4 text-sm text-ink-2">
        <h2 className="font-serif-cn text-lg font-bold text-ink">关于</h2>
        <p>演出资料来自 fddm 公共资料库（CC BY 4.0），整理者：蛋黄猫、Ray。</p>
        <p>B站 视频版权归原作者所有；本应用仅做个人流式收听，不在服务端存储或再分发。</p>
      </section>
    </div>
  );
}
