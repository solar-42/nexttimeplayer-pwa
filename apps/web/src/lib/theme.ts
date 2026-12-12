import { db, getSettings, type AccentId, type SettingRow } from "./db";

export type ThemePreference = SettingRow["theme"];
export type ResolvedTheme = "light" | "dark";

const THEME_CACHE_KEY = "ntp.theme";
const ACCENT_CACHE_KEY = "ntp.accent";
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#FAF7F2",
  dark: "#17130E",
};

export const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

export const ACCENT_OPTIONS: Array<{ value: AccentId; label: string }> = [
  { value: "sage", label: "苔绿" },
  { value: "salt", label: "海盐蓝" },
  { value: "rose", label: "晚霞粉" },
  { value: "apricot", label: "暖杏" },
  { value: "caramel", label: "焦糖橙" },
  { value: "wisteria", label: "藤紫" },
];

// 主题色选择卡上的三点色样，与 index.css 中六组 accent 色板对应
export const ACCENT_DOTS: Record<AccentId, [string, string, string]> = {
  sage: ["#DCE8DB", "#7FA287", "#3F6B52"],
  salt: ["#DCE7F0", "#7FA0BC", "#3E6685"],
  rose: ["#F0DDE3", "#C08A9C", "#8C4A5E"],
  apricot: ["#F2E5D2", "#C79A5E", "#9A6226"],
  caramel: ["#FBE3C4", "#E89A3E", "#B35D08"],
  wisteria: ["#E9E1F4", "#A78FC4", "#6E5A8E"],
};

// 模块级真源：记录最近一次应用的偏好，供系统主题切换守卫使用，避免回读 localStorage
let currentPreference: ThemePreference = "system";

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function isAccentId(value: unknown): value is AccentId {
  return value === "sage" || value === "salt" || value === "rose" || value === "apricot" || value === "caramel" || value === "wisteria";
}

export function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveTheme(pref: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (pref === "system") return prefersDark ? "dark" : "light";
  return pref;
}

export function applyTheme(pref: ThemePreference): void {
  currentPreference = pref;
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (pref === "system") {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = pref;
  }
  const resolved = resolveTheme(pref, systemPrefersDark());
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.setAttribute("content", THEME_COLORS[resolved]);
  }
}

export function applyAccent(accent: AccentId): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.accent = accent;
}

export function getCurrentPreference(): ThemePreference {
  return currentPreference;
}

export function readCachedTheme(): ThemePreference {
  try {
    const cached = localStorage.getItem(THEME_CACHE_KEY);
    if (isThemePreference(cached)) return cached;
  } catch {
    // 隐私模式下 localStorage 可能不可用，回落默认
  }
  return "system";
}

export function readCachedAccent(): AccentId {
  try {
    const cached = localStorage.getItem(ACCENT_CACHE_KEY);
    if (isAccentId(cached)) return cached;
  } catch {
    // 同上
  }
  return "sage";
}

export function bootstrapTheme(): void {
  applyTheme(readCachedTheme());
  applyAccent(readCachedAccent());
}

export async function loadThemePreference(): Promise<ThemePreference> {
  const settings = await getSettings();
  return settings.theme;
}

export async function loadAccentPreference(): Promise<AccentId> {
  const settings = await getSettings();
  return settings.accent;
}

export async function saveThemePreference(pref: ThemePreference): Promise<void> {
  const current = await getSettings();
  await db.settings.put({ ...current, theme: pref });
  try {
    localStorage.setItem(THEME_CACHE_KEY, pref);
  } catch {
    // 缓存失败不影响 IndexedDB 持久化
  }
  applyTheme(pref);
}

export async function saveAccentPreference(accent: AccentId): Promise<void> {
  const current = await getSettings();
  await db.settings.put({ ...current, accent });
  try {
    localStorage.setItem(ACCENT_CACHE_KEY, accent);
  } catch {
    // 同上
  }
  applyAccent(accent);
}

export function handleSystemThemeChange(): void {
  if (currentPreference === "system") applyTheme("system");
}

export function watchSystemTheme(onChange: (prefersDark: boolean) => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  const listener = (event: MediaQueryListEvent) => onChange(event.matches);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
