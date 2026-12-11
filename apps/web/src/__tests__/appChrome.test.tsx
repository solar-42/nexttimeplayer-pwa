import type { Track } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { usePlayerStore } from "../lib/playerStore";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

const track: Track = {
  trackKey: "BV1Md4y1T7VW:111",
  bvid: "BV1Md4y1T7VW",
  cid: "111",
  page: 1,
  title: "秋酿 (Live)",
  durationSeconds: 300,
  eventId: "11111111-1111-4111-8111-111111111111",
  sourceIndex: 0,
  sourceLabel: "长春站全场",
  sourceUrl: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
  setlistMatch: null,
};

function stubViewport(desktop: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 1024px)" ? desktop : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  usePlayerStore.setState({
    eventId: track.eventId,
    eventTitle: "长春站巡演",
    queue: [track],
    currentIndex: 0,
    playing: false,
    loading: false,
    position: 30,
    duration: 300,
    buffered: 0,
    error: null,
  });
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("AppChrome 响应式外壳", () => {
  it("renders only the mobile tab bar below 1024px", async () => {
    stubViewport(false);
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "主导航" });
    expect(nav).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "侧边栏" })).toBeNull();
    expect(screen.getByTestId("mobile-tab-bar")).toContainElement(
      screen.getByRole("link", { name: "首页" }),
    );
    expect(screen.getByRole("link", { name: "首页" })).toHaveAttribute("aria-current", "page");
    const links = ["首页", "时间轴", "贡献", "设置"];
    for (const name of links) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
  });

  it("renders only the sidebar at 1024px and above", async () => {
    stubViewport(true);
    renderAt("/events");
    expect(await screen.findByRole("complementary", { name: "侧边栏" })).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-tab-bar")).toBeNull();
    expect(screen.getAllByRole("navigation", { name: "主导航" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "时间轴" })).toHaveAttribute("aria-current", "page");
  });

  it("keeps MiniPlayer between main and the tab bar in DOM order", async () => {
    stubViewport(false);
    renderAt("/");
    const main = await screen.findByRole("main");
    const mini = screen.getByTestId("mini-player");
    const tabBar = screen.getByTestId("mobile-tab-bar");
    expect(main.compareDocumentPosition(mini) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mini.compareDocumentPosition(tabBar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("omits the mini player padding when the queue is empty", async () => {
    stubViewport(false);
    usePlayerStore.setState({ queue: [], currentIndex: -1 });
    renderAt("/");
    const main = await screen.findByRole("main");
    expect(main).toHaveAttribute("id", "main-content");
    expect(main.className).not.toContain("56px");
    expect(main.className).toContain("49px");
  });

  it("hides the tab bar and mini player on the full player route", async () => {
    stubViewport(false);
    renderAt("/player");
    await screen.findByRole("heading", { name: "秋酿 (Live)" });
    expect(screen.queryByTestId("mobile-tab-bar")).toBeNull();
    expect(screen.queryByTestId("mini-player")).toBeNull();
  });
});
