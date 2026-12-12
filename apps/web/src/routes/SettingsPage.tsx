import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router";
import { DeviceFlowConnect } from "../components/DeviceFlowConnect";
import { PageHeader } from "../components/PageHeader";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
import { Switch } from "../components/ui/Switch";
import { CACHE_CAP_BYTES, cleanupOldest, deleteEvent, listCached } from "../lib/audioCache";
import { useCatalogStore } from "../lib/catalogStore";
import { githubClientId } from "../lib/contribution/auth";
import { db, getSettings, type AudioCacheMeta } from "../lib/db";
import { formatBytes } from "../lib/format";
import { useOnline } from "../lib/network";
import { saveThemePreference, THEME_OPTIONS, type ThemePreference } from "../lib/theme";

export function SettingsPage() {
  const sync = useCatalogStore((s) => s.sync);
  const checkUpdates = useCatalogStore((s) => s.checkUpdates);
  const events = useCatalogStore((s) => s.events);
  const formatTime = (ts: number | null) =>
    ts === null ? "从未" : new Date(ts).toLocaleString("zh-CN", { hour12: false });

  const [savedCookie, setSavedCookie] = useState<string | null>(null);
  const [cookieInput, setCookieInput] = useState("");
  const [wakeLock, setWakeLock] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [cacheRows, setCacheRows] = useState<AudioCacheMeta[]>([]);
  const [autoCacheOnWifi, setAutoCacheOnWifi] = useState(true);
  const [storageEstimate, setStorageEstimate] = useState<{ usage: number; quota: number } | null>(null);
  const [cacheMessage, setCacheMessage] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemePreference>("system");
  const [themeMessage, setThemeMessage] = useState<string | null>(null);
  const online = useOnline();
  const githubEnabled = githubClientId() !== null;

  useEffect(() => {
    void getSettings().then((row) => {
      setSavedCookie(row.biliCookie);
      setWakeLock(row.wakeLock);
      setAutoCacheOnWifi(row.autoCacheOnWifi);
      setTheme(row.theme);
    });
    void (async () => {
      const [rows, estimate] = await Promise.all([
        listCached(),
        (async () => {
          try {
            const value = await navigator.storage?.estimate?.();
            return value && typeof value.usage === "number" && typeof value.quota === "number"
              ? { usage: value.usage, quota: value.quota }
              : null;
          } catch {
            return null;
          }
        })(),
      ]);
      setCacheRows(rows);
      setStorageEstimate(estimate);
    })();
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

  const changeTheme = (value: ThemePreference) => {
    setTheme(value);
    setThemeMessage(null);
    void saveThemePreference(value).catch(() => {
      setThemeMessage("主题保存失败，请重试");
    });
  };

  // WAI-ARIA radiogroup 惯例：仅选中项 tabIndex=0，方向键/Home/End 移动焦点并选中
  const themeButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onThemeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = THEME_OPTIONS.findIndex((option) => option.value === theme);
    const lastIndex = THEME_OPTIONS.length - 1;
    let nextIndex: number;
    if (event.key === "ArrowRight") {
      nextIndex = currentIndex >= lastIndex ? 0 : currentIndex + 1;
    } else if (event.key === "ArrowLeft") {
      nextIndex = currentIndex <= 0 ? lastIndex : currentIndex - 1;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = lastIndex;
    } else {
      return;
    }
    event.preventDefault();
    const nextOption = THEME_OPTIONS[nextIndex];
    if (nextOption === undefined) return;
    changeTheme(nextOption.value);
    themeButtonRefs.current[nextIndex]?.focus();
  };

  const toggleWakeLock = async (checked: boolean) => {
    setWakeLock(checked);
    const current = await getSettings();
    await db.settings.put({ ...current, wakeLock: checked });
  };

  const reloadCache = async () => {
    setCacheRows(await listCached());
  };

  const removeEventCache = async (eventId: string) => {
    await deleteEvent(eventId);
    await reloadCache();
  };

  const cleanOldest = async () => {
    const deleted = await cleanupOldest();
    setCacheMessage(`已清理 ${deleted} 首`);
    await reloadCache();
  };

  const toggleAutoCache = async (checked: boolean) => {
    setAutoCacheOnWifi(checked);
    const current = await getSettings();
    await db.settings.put({ ...current, autoCacheOnWifi: checked });
  };

  const groups = useMemo(() => {
    const map = new Map<string, { bytes: number; count: number }>();
    for (const row of cacheRows) {
      const group = map.get(row.eventId) ?? { bytes: 0, count: 0 };
      group.bytes += row.bytes;
      group.count += 1;
      map.set(row.eventId, group);
    }
    return [...map.entries()];
  }, [cacheRows]);
  const totalCacheBytes = cacheRows.reduce((sum, row) => sum + row.bytes, 0);
  const overCap = totalCacheBytes > CACHE_CAP_BYTES;
  const eventTitleOf = (eventId: string) => events.find((e) => e.id === eventId)?.data.title ?? "未知演出";

  return (
    <div className="space-y-6">
      <PageHeader title="设置" />
      <InsetGroup title="外观">
        <div className="px-4 py-3">
          <div
            role="radiogroup"
            aria-label="主题"
            className="flex gap-1 rounded-[10px] bg-fill p-1"
            onKeyDown={onThemeKeyDown}
          >
            {THEME_OPTIONS.map((option, index) => (
              <button
                key={option.value}
                ref={(element) => {
                  themeButtonRefs.current[index] = element;
                }}
                type="button"
                role="radio"
                aria-checked={theme === option.value}
                tabIndex={theme === option.value ? 0 : -1}
                onClick={() => changeTheme(option.value)}
                className={`min-h-11 flex-1 whitespace-nowrap rounded-lg px-3 text-subhead ${
                  theme === option.value
                    ? "bg-raise font-semibold text-ink shadow-sm"
                    : "text-ink"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {themeMessage !== null ? (
            <p role="alert" className="mt-2 text-footnote text-danger">
              {themeMessage}
            </p>
          ) : null}
        </div>
      </InsetGroup>

      <InsetGroup title="资料库">
        <div className="space-y-2 px-4 py-3 text-subhead">
          <p className="text-ink-2">
            版本：{sync.releaseVersion !== null ? `r${sync.releaseVersion}` : "未同步"} · 上次同步：
            {formatTime(sync.lastSyncedAt)}
          </p>
          {sync.error ? <p className="text-danger">最近错误：{sync.error}</p> : null}
          <Button variant="tinted" onClick={() => void checkUpdates(true)} disabled={sync.running}>
            {sync.running ? "检查中…" : "检查更新"}
          </Button>
        </div>
      </InsetGroup>

      {githubEnabled ? (
        <InsetGroup title="GitHub 连接">
          <div className="px-4 py-3">
            <DeviceFlowConnect online={online} onSessionChange={() => undefined} />
          </div>
        </InsetGroup>
      ) : null}

      <InsetGroup title="歌词与隐私">
        <div className="space-y-3 px-4 py-3 text-subhead">
          <p className="text-ink-2">
            {savedCookie !== null ? `已保存（尾号 ${savedCookie.slice(-4)}）` : "未配置 Cookie"}
          </p>
          <input
            aria-label="B站 Cookie"
            value={cookieInput}
            onChange={(e) => setCookieInput(e.currentTarget.value)}
            placeholder="粘贴 B站 Cookie（需包含 SESSDATA）"
            className="min-h-11 w-full rounded-[10px] bg-fill px-3 py-2 text-body text-ink placeholder:text-ink-2"
          />
          <div className="flex gap-2">
            <Button variant="tinted" onClick={() => void saveCookie()}>
              保存 Cookie
            </Button>
            {savedCookie !== null ? (
              <Button variant="destructive" onClick={() => void clearCookie()}>
                清除
              </Button>
            ) : null}
          </div>
          {message !== null ? (
            <p className={message.startsWith("已") ? "text-success" : "text-danger"}>{message}</p>
          ) : null}
          <p className="text-footnote text-ink-2">
            Cookie 仅用于字幕请求，只发送至本站 Worker 的字幕接口（/api/bili/subtitles）；从不随贡献或统计上传；推荐自托管 Worker。
          </p>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="text-body text-ink">歌词页保持屏幕常亮</span>
            <Switch
              checked={wakeLock}
              onChange={(checked) => void toggleWakeLock(checked)}
              aria-label="歌词页保持屏幕常亮"
            />
          </div>
        </div>
      </InsetGroup>

      <InsetGroup title="存储与离线">
        <div className="space-y-3 px-4 py-3 text-subhead">
          <p className="text-ink-2">
            已缓存 {cacheRows.length} 首 · {formatBytes(totalCacheBytes)}
            {storageEstimate !== null
              ? ` · 已用 ${formatBytes(storageEstimate.usage)} / 配额 ${formatBytes(storageEstimate.quota)}`
              : ""}
          </p>
          {overCap ? (
            <p className="text-danger">已超过 1 GB 软上限，建议清理最久未听的缓存。</p>
          ) : null}
          {cacheRows.length > 0 ? (
            <Button variant="tinted" onClick={() => void cleanOldest()}>
              一键清理最久未听
            </Button>
          ) : null}
          {groups.length > 0 ? (
            <ul className="divide-y divide-line rounded-[10px] bg-fill">
              {groups.map(([eventId, group]) => (
                <li key={eventId} className="flex items-center gap-3 px-3">
                  <Link to={`/events/${eventId}`} className="flex min-h-11 min-w-0 flex-1 items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-body text-ink">{eventTitleOf(eventId)}</span>
                    <span className="tabular shrink-0 text-caption text-ink-2">
                      {group.count} 首 · {formatBytes(group.bytes)}
                    </span>
                  </Link>
                  <Button
                    variant="plain"
                    aria-label="删除该场缓存"
                    onClick={() => void removeEventCache(eventId)}
                    className="min-h-11 px-2 text-caption"
                  >
                    删除
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-footnote text-ink-2">还没有缓存任何音频。</p>
          )}
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="text-body text-ink">仅在 Wi-Fi 下自动缓存正在播放的曲目</span>
            <Switch
              checked={autoCacheOnWifi}
              onChange={(checked) => void toggleAutoCache(checked)}
              aria-label="仅在 Wi-Fi 下自动缓存正在播放的曲目"
            />
          </div>
          {cacheMessage !== null ? <p className="text-success">{cacheMessage}</p> : null}
          <p className="text-footnote text-ink-2">离线缓存只存音频文件与曲目信息，不上传任何数据。</p>
        </div>
      </InsetGroup>

      <InsetGroup title="关于">
        <div className="space-y-1 px-4 py-3 text-footnote text-ink-2">
          <p>
            版本 v{__APP_VERSION__} · 提交 {__COMMIT_SHA__}
          </p>
          <p>演出资料来自 fddm 公共资料库（CC BY 4.0），整理者：蛋黄猫、Ray。</p>
          <p>B站 视频版权归原作者所有；本应用仅做个人流式收听，不在服务端存储或再分发。</p>
        </div>
      </InsetGroup>
    </div>
  );
}
