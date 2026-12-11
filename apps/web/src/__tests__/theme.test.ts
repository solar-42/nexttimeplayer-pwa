import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../lib/db";
import {
  applyTheme,
  readCachedTheme,
  resolveTheme,
  saveThemePreference,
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

function themeColorContents(): string[] {
  return [...document.querySelectorAll('meta[name="theme-color"]')].map(
    (meta) => meta.getAttribute("content") ?? "",
  );
}

beforeEach(async () => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.head.innerHTML =
    '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#faf8f5">' +
    '<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0b0b0f">';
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
    expect(themeColorContents()).toEqual(["#0b0b0f", "#0b0b0f"]);
  });

  it("强制浅色在深色系统下仍解析为浅色", () => {
    stubMatchMedia(true);
    applyTheme("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(themeColorContents()).toEqual(["#faf8f5", "#faf8f5"]);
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
