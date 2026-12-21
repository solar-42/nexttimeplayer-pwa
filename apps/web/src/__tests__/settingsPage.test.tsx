import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CACHE_CAP_BYTES, audioCacheKey } from "../lib/audioCache";
import { db, DEFAULT_SETTINGS } from "../lib/db";
import { applyAppUpdate, checkForAppUpdate, hardRefreshApp, type ServiceWorkerLike } from "../lib/pwa";
import { SettingsPage } from "../routes/SettingsPage";

vi.mock("../lib/pwa", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/pwa")>();
  return {
    ...actual,
    applyAppUpdate: vi.fn(),
    checkForAppUpdate: vi.fn(async () => ({ state: "latest", waiting: null })),
    hardRefreshApp: vi.fn(async () => undefined),
  };
});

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
  localStorage.clear();
  delete document.documentElement.dataset.accent;
  delete document.documentElement.dataset.theme;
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
  it("切换主题色写入 settings 并应用 data-accent，切换外观写入 theme", async () => {
    await db.settings.put({ ...DEFAULT_SETTINGS });
    renderSettings();
    const salt = await screen.findByRole("radio", { name: "海盐蓝" });
    fireEvent.click(salt);
    await waitFor(async () => {
      const row = await db.settings.get(1);
      expect(row?.accent).toBe("salt");
      expect(document.documentElement.dataset.accent).toBe("salt");
    });
    expect(salt).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("radio", { name: "焦糖橙" }));
    await waitFor(async () => {
      const row = await db.settings.get(1);
      expect(row?.accent).toBe("caramel");
      expect(document.documentElement.dataset.accent).toBe("caramel");
    });

    fireEvent.change(screen.getByLabelText("外观"), { target: { value: "dark" } });
    await waitFor(async () => {
      const row = await db.settings.get(1);
      expect(row?.theme).toBe("dark");
      expect(document.documentElement.dataset.theme).toBe("dark");
    });
    fireEvent.change(screen.getByLabelText("外观"), { target: { value: "system" } });
    await waitFor(async () => {
      const row = await db.settings.get(1);
      expect(row?.theme).toBe("system");
      expect(document.documentElement.dataset.theme).toBeUndefined();
    });
  });

  it("主题色 radiogroup 采用 roving tabindex，方向键循环、Home/End 聚焦并选中", async () => {
    await db.settings.put({ ...DEFAULT_SETTINGS });
    renderSettings();
    const group = screen.getByRole("radiogroup", { name: "主题色" });
    const sage = await screen.findByRole("radio", { name: "苔绿" });
    const salt = screen.getByRole("radio", { name: "海盐蓝" });
    const rose = screen.getByRole("radio", { name: "晚霞粉" });
    const apricot = screen.getByRole("radio", { name: "暖杏" });
    const caramel = screen.getByRole("radio", { name: "焦糖橙" });
    const wisteria = screen.getByRole("radio", { name: "藤紫" });

    // 仅选中项进入 Tab 序
    expect(sage).toHaveAttribute("tabindex", "0");
    for (const other of [salt, rose, apricot, caramel, wisteria]) {
      expect(other).toHaveAttribute("tabindex", "-1");
    }

    sage.focus();
    fireEvent.keyDown(sage, { key: "ArrowRight" });
    await waitFor(() => expect(salt).toHaveAttribute("aria-checked", "true"));
    expect(salt).toHaveAttribute("tabindex", "0");
    expect(sage).toHaveAttribute("tabindex", "-1");
    expect(document.activeElement).toBe(salt);

    fireEvent.keyDown(salt, { key: "ArrowDown" });
    await waitFor(() => expect(rose).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(rose);

    fireEvent.keyDown(rose, { key: "ArrowRight" });
    await waitFor(() => expect(apricot).toHaveAttribute("aria-checked", "true"));
    fireEvent.keyDown(apricot, { key: "ArrowRight" });
    await waitFor(() => expect(caramel).toHaveAttribute("aria-checked", "true"));
    fireEvent.keyDown(caramel, { key: "ArrowRight" });
    await waitFor(() => expect(wisteria).toHaveAttribute("aria-checked", "true"));

    // 循环：最后一个再按右方向键回到第一个
    fireEvent.keyDown(wisteria, { key: "ArrowRight" });
    await waitFor(() => expect(sage).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(sage);

    // 反向循环：第一个按左方向键跳到最后
    fireEvent.keyDown(sage, { key: "ArrowLeft" });
    await waitFor(() => expect(wisteria).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(wisteria);

    fireEvent.keyDown(wisteria, { key: "Home" });
    await waitFor(() => expect(sage).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(sage);

    fireEvent.keyDown(sage, { key: "End" });
    await waitFor(() => expect(wisteria).toHaveAttribute("aria-checked", "true"));
    expect(document.activeElement).toBe(wisteria);
    expect(group).toContainElement(wisteria);
  });
});

it("groups settings into the seven inset sections", async () => {
  renderSettings();
  for (const name of ["外观", "资料库", "歌词与隐私", "存储与离线", "应用版本", "开发者", "关于"]) {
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

it("shows version and commit in the app version card", async () => {
  renderSettings();
  expect(await screen.findByRole("heading", { name: "应用版本" })).toBeInTheDocument();
  expect(screen.getByText(`v${__APP_VERSION__}`)).toBeInTheDocument();
  expect(screen.getByText(__COMMIT_SHA__)).toBeInTheDocument();
});

describe("应用版本与手动更新", () => {
  it("reports latest after a manual update check", async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "检查更新" }));
    expect(await screen.findByText("当前已是最新版本")).toBeInTheDocument();
    expect(vi.mocked(checkForAppUpdate)).toHaveBeenCalledTimes(1);
  });

  it("offers a restart when an update is waiting", async () => {
    const waiting = {
      state: "installed",
      postMessage: vi.fn(),
      addEventListener: vi.fn(),
    } as unknown as ServiceWorkerLike;
    vi.mocked(checkForAppUpdate).mockResolvedValueOnce({ state: "available", waiting });
    const user = userEvent.setup();
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "检查更新" }));
    await screen.findByText("发现新版本，重启应用后生效");
    await user.click(screen.getByRole("button", { name: "立即更新并重启" }));
    expect(vi.mocked(applyAppUpdate)).toHaveBeenCalledWith(waiting);
  });

  it("force refresh waits for confirmation before clearing shell caches", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "强制刷新" }));
    expect(vi.mocked(hardRefreshApp)).not.toHaveBeenCalled();
    confirmSpy.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "强制刷新" }));
    await vi.waitFor(() => expect(vi.mocked(hardRefreshApp)).toHaveBeenCalledTimes(1));
    confirmSpy.mockRestore();
  });
});

it("links the developer card to the Bilibili space and source code", async () => {
  renderSettings();
  expect(await screen.findByRole("heading", { name: "开发者" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "访问哔哩哔哩个人空间" })).toHaveAttribute(
    "href",
    "https://space.bilibili.com/3493139880872318",
  );
  expect(screen.getByRole("img", { name: "Solar42 头像" })).toHaveAttribute("src", "/solar42.svg");
  expect(screen.getByRole("link", { name: "源代码" })).toHaveAttribute(
    "href",
    "https://github.com/solar-42/nexttimeplayer-pwa",
  );
});

describe("应用版本卡片置顶与分享", () => {
  it("renders the version card as the first section with site name, link and help entry", async () => {
    renderSettings();
    const headings = await screen.findAllByRole("heading", { level: 2 });
    expect(headings[0]).toHaveTextContent("应用版本");
    expect(screen.getByText(/NextTimePlayer · 房东的猫现场/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "https://live.solar42.cc" })).toHaveAttribute(
      "href",
      "https://live.solar42.cc",
    );
    expect(screen.getByRole("link", { name: "使用说明" })).toHaveAttribute("href", "/help");
  });

  it.each(["shared", "cancelled"])("leaves clipboard untouched when native share is %s", async (outcome) => {
    const writeText = vi.fn(async () => undefined);
    const share = vi.fn(async () => {
      if (outcome === "cancelled") throw new DOMException("cancel", "AbortError");
    });
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "点击分享应用" }));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: "https://live.solar42.cc" }));
    expect(writeText).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, "share");
  });

  it("offers explicit copy if native sharing fails without overwriting the clipboard", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    const share = vi.fn(async () => { throw new Error("failed"); });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "点击分享应用" }));
    expect(writeText).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "复制链接" }));
    expect(writeText).toHaveBeenCalledWith("NextTimePlayer 房东的猫现场演出 https://live.solar42.cc");
    expect(await screen.findByRole("button", { name: "已复制" })).toBeInTheDocument();
    Reflect.deleteProperty(navigator, "share");
  });

  it("offers a manual copy when both clipboard methods fail", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    document.execCommand = vi.fn(() => false);
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "点击分享应用" }));
    expect(await screen.findByText(/复制失败/)).toBeInTheDocument();
  });

  it("falls back to textarea execCommand when clipboard API fails", async () => {
    const writeText = vi.fn(async () => {
      throw new Error("denied");
    });
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;
    renderSettings();
    await user.click(await screen.findByRole("button", { name: "点击分享应用" }));
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(await screen.findByRole("button", { name: "已复制" })).toBeInTheDocument();
  });
});
