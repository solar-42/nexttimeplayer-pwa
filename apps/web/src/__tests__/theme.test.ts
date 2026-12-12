import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, DEFAULT_SETTINGS } from "../lib/db";
import {
  applyAccent,
  applyTheme,
  bootstrapTheme,
  getCurrentPreference,
  handleSystemThemeChange,
  loadAccentPreference,
  loadThemePreference,
  readCachedAccent,
  readCachedTheme,
  resolveTheme,
  saveAccentPreference,
  saveThemePreference,
  watchSystemTheme,
} from "../lib/theme";

function stubMatchMedia(matches: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    (query: string) => ({
      matches,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  );
}

type MediaChangeListener = (event: { matches: boolean }) => void;

// 可手动触发 change 的 matchMedia 桩：记录注册的 listener 与移除操作，供系统主题切换测试使用
function stubControllableMatchMedia(initialMatches: boolean): {
  setMatches: (matches: boolean) => void;
} {
  let listener: MediaChangeListener | undefined;
  const query = {
    matches: initialMatches,
    media: "(prefers-color-scheme: dark)",
    addEventListener: (type: string, callback: MediaChangeListener) => {
      if (type === "change") listener = callback;
    },
    removeEventListener: (type: string, callback: MediaChangeListener) => {
      if (type === "change" && listener === callback) listener = undefined;
    },
  };
  vi.stubGlobal("matchMedia", () => query);
  return {
    setMatches(matches: boolean) {
      query.matches = matches;
      listener?.({ matches });
    },
  };
}

function themeColorContents(): string[] {
  return [...document.querySelectorAll('meta[name="theme-color"]')].map(
    (meta) => meta.getAttribute("content") ?? "",
  );
}

beforeEach(async () => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-accent");
  document.head.innerHTML =
    '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#FAF7F2">' +
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#17130E">';
  await db.settings.clear();
});

describe("resolveTheme", () => {
  it("system 跟随系统偏好", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("强制值不受系统影响", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});

describe("applyTheme", () => {
  it("强制深色写入 data-theme 并同步 theme-color", () => {
    stubMatchMedia(false);
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(themeColorContents()).toEqual(["#17130E", "#17130E"]);
  });

  it("强制浅色在深色系统下仍解析为浅色", () => {
    stubMatchMedia(true);
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(themeColorContents()).toEqual(["#FAF7F2", "#FAF7F2"]);
  });

  it("跟随系统时移除 data-theme", () => {
    stubMatchMedia(false);
    document.documentElement.dataset.theme = "dark";
    applyTheme("system");
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});

describe("readCachedTheme", () => {
  it("无缓存或非法值时回落 system", () => {
    expect(readCachedTheme()).toBe("system");
    localStorage.setItem("ntp.theme", "neon");
    expect(readCachedTheme()).toBe("system");
  });

  it("读取合法缓存", () => {
    localStorage.setItem("ntp.theme", "dark");
    expect(readCachedTheme()).toBe("dark");
  });
});

describe("saveThemePreference", () => {
  it("写入 IndexedDB、localStorage 并立即应用", async () => {
    stubMatchMedia(false);
    await saveThemePreference("dark");
    const row = await db.settings.get(1);
    expect(row?.theme).toBe("dark");
    expect(localStorage.getItem("ntp.theme")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});

describe("bootstrapTheme", () => {
  it("按本地缓存首帧应用 data-theme 与 theme-color", () => {
    stubMatchMedia(false);
    localStorage.setItem("ntp.theme", "dark");
    bootstrapTheme();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(themeColorContents()).toEqual(["#17130E", "#17130E"]);
  });

  it("同时应用缓存的主题色，缺省回落到苔绿", () => {
    localStorage.setItem("ntp.accent", "rose");
    bootstrapTheme();
    expect(document.documentElement.dataset.accent).toBe("rose");
    localStorage.clear();
    bootstrapTheme();
    expect(document.documentElement.dataset.accent).toBe("sage");
  });
});

describe("主题色", () => {
  it("applyAccent 写入 data-accent", () => {
    applyAccent("apricot");
    expect(document.documentElement.dataset.accent).toBe("apricot");
  });

  it("readCachedAccent 忽略非法值", () => {
    expect(readCachedAccent()).toBe("sage");
    localStorage.setItem("ntp.accent", "neon");
    expect(readCachedAccent()).toBe("sage");
    localStorage.setItem("ntp.accent", "salt");
    expect(readCachedAccent()).toBe("salt");
  });

  it("saveAccentPreference 写入 IndexedDB、localStorage 并立即应用", async () => {
    await saveAccentPreference("salt");
    const row = await db.settings.get(1);
    expect(row?.accent).toBe("salt");
    expect(localStorage.getItem("ntp.accent")).toBe("salt");
    expect(document.documentElement.dataset.accent).toBe("salt");
  });

  it("loadAccentPreference 从 IndexedDB 读取，无记录时回落 sage", async () => {
    expect(await loadAccentPreference()).toBe("sage");
    await db.settings.put({ ...DEFAULT_SETTINGS, accent: "rose" });
    expect(await loadAccentPreference()).toBe("rose");
  });
});

describe("loadThemePreference", () => {
  it("从 IndexedDB 读取偏好，无记录时回落 system", async () => {
    await db.settings.put({ ...DEFAULT_SETTINGS, theme: "light" });
    expect(await loadThemePreference()).toBe("light");
    await db.settings.clear();
    expect(await loadThemePreference()).toBe("system");
  });
});

describe("watchSystemTheme", () => {
  it("系统主题变化时回调收到 matches，dispose 后不再回调", () => {
    const system = stubControllableMatchMedia(false);
    const received: boolean[] = [];
    const dispose = watchSystemTheme((prefersDark) => {
      received.push(prefersDark);
    });
    system.setMatches(true);
    expect(received).toEqual([true]);
    dispose();
    system.setMatches(false);
    expect(received).toEqual([true]);
  });
});

describe("handleSystemThemeChange", () => {
  it("仅跟随系统时按系统偏好重新应用，强制主题保持不变", () => {
    const system = stubControllableMatchMedia(false);
    applyTheme("system");
    expect(getCurrentPreference()).toBe("system");
    system.setMatches(true);
    handleSystemThemeChange();
    expect(themeColorContents()).toEqual(["#17130E", "#17130E"]);
    applyTheme("dark");
    system.setMatches(false);
    handleSystemThemeChange();
    expect(getCurrentPreference()).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(themeColorContents()).toEqual(["#17130E", "#17130E"]);
  });
});
