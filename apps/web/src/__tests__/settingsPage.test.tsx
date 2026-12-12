import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_CAP_BYTES, audioCacheKey } from "../lib/audioCache";
import { db, DEFAULT_SETTINGS } from "../lib/db";
import { SettingsPage } from "../routes/SettingsPage";

function renderSettings() {
  return render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await db.settings.clear();
  await db.audioCache.clear();
});

describe("SettingsPage 歌词与隐私", () => {
  it("rejects cookies without SESSDATA and saves valid ones with a masked tail", async () => {
    const user = userEvent.setup();
    renderSettings();
    const input = screen.getByLabelText("B站 Cookie");
    await user.type(input, "foo=bar");
    await user.click(screen.getByRole("button", { name: "保存 Cookie" }));
    expect(await screen.findByText("Cookie 需包含 SESSDATA")).toBeInTheDocument();
    expect((await screen.findByText("Cookie 需包含 SESSDATA")).className).toContain("text-danger");
    await user.clear(input);
    await user.type(input, "SESSDATA=abcdef1234");
    await user.click(screen.getByRole("button", { name: "保存 Cookie" }));
    expect(await screen.findByText(/已保存（尾号 1234）/)).toBeInTheDocument();
    const row = await db.settings.get(1);
    expect(row?.biliCookie).toBe("SESSDATA=abcdef1234");
  });

  it("clears the saved cookie", async () => {
    await db.settings.put({ ...DEFAULT_SETTINGS, biliCookie: "SESSDATA=zzzz9999" });
    const user = userEvent.setup();
    renderSettings();
    expect(await screen.findByText(/已保存（尾号 9999）/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "清除" }));
    expect(await screen.findByText("未配置 Cookie")).toBeInTheDocument();
    expect((await db.settings.get(1))?.biliCookie).toBeNull();
  });

  it("persists the wake lock toggle", async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByRole("switch", { name: /歌词页保持屏幕常亮/ }));
    await vi.waitFor(async () => expect((await db.settings.get(1))?.wakeLock).toBe(true));
  });

  it("keeps the cookie input and switches at the 44px touch target", () => {
    renderSettings();
    expect(screen.getByLabelText("B站 Cookie").className).toContain("min-h-11");
    expect(screen.getByRole("switch", { name: /歌词页保持屏幕常亮/ }).className).toContain("h-11");
    expect(screen.getByRole("switch", { name: /仅在 Wi-Fi 下自动缓存/ }).className).toContain("h-11");
  });
});

describe("SettingsPage 存储与离线", () => {
  it("shows cached totals and deletes a whole event cache", async () => {
    await db.audioCache.bulkPut([
      { key: audioCacheKey("BV1", "1"), bvid: "BV1", cid: "1", title: "a", eventId: "evt-1", bytes: 10, cachedAt: 1 },
      { key: audioCacheKey("BV1", "2"), bvid: "BV1", cid: "2", title: "b", eventId: "evt-1", bytes: 20, cachedAt: 2 },
    ]);
    const user = userEvent.setup();
    renderSettings();
    expect(await screen.findByText(/已缓存 2 首/)).toBeInTheDocument();
    expect(screen.getByText("2 首 · 30 B")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "删除该场缓存" }));
    await vi.waitFor(async () => expect(await db.audioCache.count()).toBe(0));
  });

  it("links each cached event to its detail page", async () => {
    await db.audioCache.put({
      key: audioCacheKey("BV1", "1"),
      bvid: "BV1",
      cid: "1",
      title: "a",
      eventId: "evt-1",
      bytes: 10,
      cachedAt: 1,
    });
    renderSettings();
    const link = await screen.findByRole("link", { name: /1 首 · 10 B/ });
    expect(link).toHaveAttribute("href", "/events/evt-1");
  });

  it("warns above the 1 GB soft cap and cleans the oldest tracks", async () => {
    await db.audioCache.put({
      key: audioCacheKey("BV1", "1"),
      bvid: "BV1",
      cid: "1",
      title: "big",
      eventId: "evt-1",
      bytes: CACHE_CAP_BYTES + 1,
      cachedAt: 1,
    });
    const user = userEvent.setup();
    renderSettings();
    expect(await screen.findByText(/超过 1 GB 软上限/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "一键清理最久未听" }));
    await vi.waitFor(async () => expect(await db.audioCache.count()).toBe(0));
    expect(await screen.findByText(/已清理 1 首/)).toBeInTheDocument();
    expect((await screen.findByText(/已清理 1 首/)).className).toContain("text-success");
  });

  it("persists the Wi-Fi auto-cache toggle", async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(screen.getByRole("switch", { name: /仅在 Wi-Fi 下自动缓存/ }));
    await vi.waitFor(async () => expect((await db.settings.get(1))?.autoCacheOnWifi).toBe(false));
  });
});

describe("外观主题", () => {
  it("切换深色写入 settings 并应用 data-theme，切回跟随系统移除属性", async () => {
    await db.settings.clear();
    await db.settings.put({ ...DEFAULT_SETTINGS });
    renderSettings();
    const dark = await screen.findByRole("radio", { name: "深色" });
    fireEvent.click(dark);
    await waitFor(async () => {
      const row = await db.settings.get(1);
      expect(row?.theme).toBe("dark");
      expect(document.documentElement.dataset.theme).toBe("dark");
    });
    expect(dark).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: "跟随系统" }));
    await waitFor(async () => {
      const row = await db.settings.get(1);
      expect(row?.theme).toBe("system");
      expect(document.documentElement.dataset.theme).toBeUndefined();
    });
    localStorage.clear();
  });

  it("radiogroup 采用 roving tabindex，方向键循环、Home/End 聚焦并选中", async () => {
    await db.settings.clear();
    await db.settings.put({ ...DEFAULT_SETTINGS });
    renderSettings();
    const group = screen.getByRole("radiogroup", { name: "主题" });
    const system = await screen.findByRole("radio", { name: "跟随系统" });
    const light = screen.getByRole("radio", { name: "浅色" });
    const dark = screen.getByRole("radio", { name: "深色" });

    // 仅选中项进入 Tab 序
    expect(system).toHaveAttribute("tabindex", "0");
    expect(light).toHaveAttribute("tabindex", "-1");
    expect(dark).toHaveAttribute("tabindex", "-1");

    system.focus();
    fireEvent.keyDown(system, { key: "ArrowRight" });
    await waitFor(() => expect(light).toHaveAttribute("aria-checked", "true"));
    expect(light).toHaveAttribute("tabindex", "0");
    expect(system).toHaveAttribute("tabindex", "-1");
    expect(document.activeElement).toBe(light);

    fireEvent.keyDown(light, { key: "ArrowRight" });
    await waitFor(() => expect(dark).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(dark);

    // 循环：最后一个再按右方向键回到第一个
    fireEvent.keyDown(dark, { key: "ArrowRight" });
    await waitFor(() => expect(system).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(system);

    // 反向循环：第一个按左方向键跳到最后
    fireEvent.keyDown(system, { key: "ArrowLeft" });
    await waitFor(() => expect(dark).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(dark);

    fireEvent.keyDown(dark, { key: "Home" });
    await waitFor(() => expect(system).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(system);

    fireEvent.keyDown(system, { key: "End" });
    await waitFor(() => expect(dark).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(dark);
    expect(group).toContainElement(dark);

    localStorage.clear();
  });
});

it("groups settings into the five inset sections", async () => {
  renderSettings();
  for (const name of ["外观", "资料库", "歌词与隐私", "存储与离线", "关于"]) {
    expect(await screen.findByRole("heading", { name })).toBeInTheDocument();
  }
});

it("shows the GitHub connection group once a client id is configured", async () => {
  vi.stubEnv("VITE_GITHUB_CLIENT_ID", "client-123");
  try {
    renderSettings();
    expect(await screen.findByRole("heading", { name: "GitHub 连接" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "连接 GitHub" })).toBeInTheDocument();
  } finally {
    vi.unstubAllEnvs();
  }
});

it("shows the app version and commit in the about section", async () => {
  renderSettings();
  expect(await screen.findByText(new RegExp(`版本 v${__APP_VERSION__.replace(/\./g, "\\.")} · 提交 ${__COMMIT_SHA__}`))).toBeInTheDocument();
});
