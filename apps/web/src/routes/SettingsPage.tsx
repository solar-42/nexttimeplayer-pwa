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
import { db, getSettings, type AccentId, type AudioCacheMeta } from "../lib/db";
import { formatBytes } from "../lib/format";
import { useOnline } from "../lib/network";
import { SITE_NAME, SITE_SHARE_TEXT, SITE_URL } from "../lib/site";
import { applyAppUpdate, checkForAppUpdate, hardRefreshApp, type ServiceWorkerLike } from "../lib/pwa";
import {
  ACCENT_DOTS,
  ACCENT_OPTIONS,
  saveAccentPreference,
  saveThemePreference,
  THEME_OPTIONS,
  type ThemePreference,
} from "../lib/theme";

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
  const [accent, setAccent] = useState<AccentId>("sage");
  const [themeMessage, setThemeMessage] = useState<string | null>(null);
  const online = useOnline();
  const githubEnabled = githubClientId() !== null;
  const [appUpdate, setAppUpdate] = useState<ServiceWorkerLike | null>(null);
  const [appUpdateStatus, setAppUpdateStatus] = useState<string | null>(null);
  const [appUpdateChecking, setAppUpdateChecking] = useState(false);
  const [shareError, setShareError] = useState<"share" | "copy" | null>(null);
  const themeEdited = useRef(false);
  const accentEdited = useRef(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    void getSettings().then((row) => {
      setSavedCookie(row.biliCookie);
      setWakeLock(row.wakeLock);
      setAutoCacheOnWifi(row.autoCacheOnWifi);
      if (!themeEdited.current) setTheme(row.theme);
      if (!accentEdited.current) setAccent(row.accent);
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
    themeEdited.current = true;
    setTheme(value);
    setThemeMessage(null);
    void saveThemePreference(value).catch(() => {
      setThemeMessage("外观保存失败，请重试");
    });
  };

  const changeAccent = (value: AccentId) => {
    accentEdited.current = true;
    setAccent(value);
    setThemeMessage(null);
    void saveAccentPreference(value).catch(() => {
      setThemeMessage("主题色保存失败，请重试");
    });
  };

  // WAI-ARIA radiogroup 惯例：仅选中项 tabIndex=0，方向键/Home/End 移动焦点并选中
  const accentButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const onAccentKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = ACCENT_OPTIONS.findIndex((option) => option.value === accent);
    const lastIndex = ACCENT_OPTIONS.length - 1;
    let nextIndex: number;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = currentIndex >= lastIndex ? 0 : currentIndex + 1;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = currentIndex <= 0 ? lastIndex : currentIndex - 1;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = lastIndex;
    } else {
      return;
    }
    event.preventDefault();
    const nextOption = ACCENT_OPTIONS[nextIndex];
    if (nextOption === undefined) return;
    changeAccent(nextOption.value);
    accentButtonRefs.current[nextIndex]?.focus();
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

  const checkAppUpdate = async () => {
    setAppUpdateChecking(true);
    setAppUpdateStatus(null);
    const result = await checkForAppUpdate();
    setAppUpdateChecking(false);
    if (result.state === "available" && result.waiting !== null) {
      setAppUpdate(result.waiting);
      setAppUpdateStatus("发现新版本，重启应用后生效");
      return;
    }
    setAppUpdate(null);
    setAppUpdateStatus(
      result.state === "latest"
        ? "当前已是最新版本"
        : result.state === "unreachable"
          ? "无法检查更新，请检查网络后重试"
          : "当前环境不支持应用内更新检查",
    );
  };

  const shareApp = async () => {
    setShareError(null);
    setLinkCopied(false);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: SITE_NAME, text: "NextTimePlayer 房东的猫现场演出", url: SITE_URL });
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
        setShareError("share");
      }
      return;
    }
    await copySiteLink();
  };

  const copySiteLink = async () => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(SITE_SHARE_TEXT);
      copied = true;
    } catch {
      // clipboard API 不可用（如非安全上下文/旧浏览器）时降级到 textarea + execCommand
      const textarea = document.createElement("textarea");
      textarea.value = SITE_SHARE_TEXT;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }
      textarea.remove();
    }
    if (!copied) {
      setShareError("copy");
      return;
    }
    setShareError(null);
    setLinkCopied(true);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setLinkCopied(false), 2000);
  };

  const forceRefresh = async () => {
    if (!window.confirm("清除应用外壳缓存并重新加载？已缓存的音频会保留。")) return;
    await hardRefreshApp();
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
      <InsetGroup title="应用版本">
        <div className="space-y-3 px-4 py-3 text-subhead">
          <p className="text-ink">
            {SITE_NAME}
            <br />
            <a href={SITE_URL} target="_blank" rel="noreferrer" className="break-all text-accent-text">
              {SITE_URL}
            </a>
          </p>
          <p className="text-ink">
            版本 <span className="tabular font-semibold">v{__APP_VERSION__}</span> · 提交{" "}
            <span className="tabular">{__COMMIT_SHA__}</span>
          </p>
          <p role="status" className={`text-footnote ${appUpdate !== null ? "text-accent-text" : "text-ink-2"}`}>
            {appUpdateStatus ?? "已安装到主屏幕时没有下拉刷新：可在此检查新版本或强制刷新。"}
          </p>
          <div className="flex flex-wrap gap-2">
            {appUpdate !== null ? (
              <Button variant="filled" onClick={() => applyAppUpdate(appUpdate)}>
                立即更新并重启
              </Button>
            ) : (
              <Button variant="tinted" onClick={() => void checkAppUpdate()} disabled={appUpdateChecking}>
                {appUpdateChecking ? "检查中…" : "检查更新"}
              </Button>
            )}
            <Button variant="plain" onClick={() => void forceRefresh()}>
              强制刷新
            </Button>
            <Button variant="tinted" onClick={() => void shareApp()}>
              {linkCopied ? "已复制" : "点击分享应用"}
            </Button>
            <Link
              to="/help"
              className="inline-flex min-h-11 items-center justify-center rounded-control bg-accent-wash px-4 text-headline font-semibold text-accent-text transition-transform duration-100 ease-out active:scale-[0.97]"
            >
              使用说明
            </Link>
          </div>
          {shareError === "share" && (
            <div role="alert" className="flex items-center gap-2 text-footnote text-ink-2">
              系统分享不可用
              <Button variant="tinted" onClick={() => void copySiteLink()}>复制链接</Button>
            </div>
          )}
          {shareError === "copy" && (
            <p role="alert" className="text-footnote text-danger">复制失败，请长按或选中上方链接手动复制。</p>
          )}
        </div>
      </InsetGroup>

      <InsetGroup title="外观">
        <div className="space-y-4 px-4 py-4">
          <h3 className="text-headline text-ink">主题与外观</h3>
          <div
            role="radiogroup"
            aria-label="主题色"
            className="grid grid-cols-2 gap-2.5"
            onKeyDown={onAccentKeyDown}
          >
            {ACCENT_OPTIONS.map((option, index) => {
              const selected = accent === option.value;
              return (
                <button
                  key={option.value}
                  ref={(element) => {
                    accentButtonRefs.current[index] = element;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => changeAccent(option.value)}
                  className={`flex min-h-11 items-center gap-2.5 rounded-control border px-3 text-subhead transition-colors ${
                    selected
                      ? "border-accent-border bg-accent-wash font-semibold text-accent-text"
                      : "border-line bg-surface text-ink"
                  }`}
                >
                  <span aria-hidden="true" className="flex shrink-0 gap-0.5">
                    {ACCENT_DOTS[option.value].map((color) => (
                      <span key={color} className="h-2 w-2 rounded-full" style={{ background: color }} />
                    ))}
                  </span>
                  {option.label}
                </button>
              );
            })}
          </div>
          <div>
            <label htmlFor="theme-select" className="mb-1.5 block text-footnote text-ink-2">
              外观
            </label>
            <div className="relative">
              <select
                id="theme-select"
                value={theme}
                onChange={(event) => changeTheme(event.currentTarget.value as ThemePreference)}
                className="min-h-11 w-full appearance-none rounded-control border border-line bg-fill px-3.5 pr-10 text-body text-ink"
              >
                {THEME_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-caption text-ink-2"
              >
                ▾
              </span>
            </div>
          </div>
          {themeMessage !== null ? (
            <p role="alert" className="text-footnote text-danger">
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
            {sync.running ? "检查中…" : "检查资料库更新"}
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
            className="min-h-11 w-full rounded-control bg-fill px-3 py-2 text-body text-ink placeholder:text-ink-2"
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
            <ul className="divide-y divide-line rounded-control bg-fill">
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
            <span className="text-body text-ink">仅在 Wi-Fi 下自动缓存</span>
            <Switch
              checked={autoCacheOnWifi}
              onChange={(checked) => void toggleAutoCache(checked)}
              aria-label="仅在 Wi-Fi 下自动缓存"
            />
          </div>
          {cacheMessage !== null ? <p className="text-success">{cacheMessage}</p> : null}
          <p className="text-footnote text-ink-2">开启后，暂停 10 秒或播放反复卡住时，会尝试缓存整首音频。无法确认 Wi-Fi 或开启省流量模式时，可手动缓存。</p>
        </div>
      </InsetGroup>

      <InsetGroup title="开发者">
        <div className="space-y-1 px-4 py-3 text-subhead">
          <p className="flex items-center gap-3 text-ink">
            <img src="/solar42.svg" alt="Solar42 头像" className="h-12 w-12 rounded-full" />
            <span>来自 B 站的 Solar42</span>
          </p>
          <p className="space-x-4">
            <a
              href="https://space.bilibili.com/3493139880872318"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center text-accent-text"
            >
              访问哔哩哔哩个人空间
            </a>
            <a
              href="https://github.com/solar-42/nexttimeplayer-pwa"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center text-accent-text"
            >
              源代码
            </a>
          </p>
        </div>
      </InsetGroup>

      <InsetGroup title="关于">
        <div className="space-y-1 px-4 py-3 text-footnote text-ink-2">
          <p>演出资料来自 fddm 公共资料库（CC BY 4.0），整理者：蛋黄猫、Ray。</p>
          <p>B站 视频版权归原作者所有；本应用仅做个人流式收听，不在服务端存储或再分发。</p>
        </div>
      </InsetGroup>
    </div>
  );
}
