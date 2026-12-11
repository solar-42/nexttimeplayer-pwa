import { db, getSettings, type SettingRow } from "./db";

export type ThemePreference = SettingRow["theme"];
export type ResolvedTheme = "light" | "dark";

const THEME_CACHE_KEY = "ntp.theme";
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#F2F2F7",
  dark: "#000000",
};

export const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
];

// 模块级真源：记录最近一次应用的偏好，供系统主题切换守卫使用，避免回读 localStorage
let currentPreference: ThemePreference = "system";

function isThemePreference(value: unknown): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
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

export function bootstrapTheme(): void {
  applyTheme(readCachedTheme());
}

export async function loadThemePreference(): Promise<ThemePreference> {
  const settings = await getSettings();
  return settings.theme;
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
