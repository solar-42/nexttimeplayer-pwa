import type { Track } from "@nexttimeplayer/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { usePlayerStore } from "../lib/playerStore";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

const trackA: Track = {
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
  setlistMatch: { entryId: "49307814-94f9-5696-b157-decd1cfc3a2e", position: 1, songTitle: "秋酿", isAlternate: false },
};
const trackB: Track = {
  ...trackA,
  trackKey: "BV1Md4y1T7VW:222",
  cid: "222",
  page: 2,
  title: "云烟成雨 (Live)",
  setlistMatch: { entryId: "5b2f1f7e-9a7e-4cbd-8f5a-2c9f0d1a3b4c", position: 2, songTitle: "云烟成雨", isAlternate: false },
};

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  sessionStorage.clear();
  usePlayerStore.setState({
    eventId: trackA.eventId,
    eventTitle: "长春站巡演",
    queue: [trackA, trackB],
    currentIndex: 0,
    playing: false,
    loading: false,
    position: 30,
    duration: 300,
    buffered: 0,
    error: null,
  });
});

afterEach(() => {
  usePlayerStore.getState().stop();
  vi.restoreAllMocks();
});

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("PlayerPage", () => {
  it("renders the current track, badge and queue", async () => {
    renderAt("/player");
    expect(await screen.findByRole("heading", { name: "秋酿 (Live)" })).toBeInTheDocument();
    expect(screen.getByText("播放队列")).toBeInTheDocument();
    // 全局 MiniPlayer 也展示同一徽标文案，断言范围限定到播放页本体
    expect(within(screen.getByRole("article")).getByText(/歌单第 1 首 · 秋酿/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /在 B站 看原视频/ })).toHaveAttribute("href", trackA.sourceUrl);
  });

  it("switches tracks when a queue row is selected", async () => {
    const user = userEvent.setup();
    renderAt("/player");
    await user.click(await screen.findByRole("button", { name: /云烟成雨 \(Live\)/ }));
    await vi.waitFor(() => expect(usePlayerStore.getState().currentIndex).toBe(1));
  });

  it("renders the progress slider with the elapsed time", async () => {
    renderAt("/player");
    const slider = await screen.findByLabelText("拖动进度");
    expect(slider).toHaveValue("30");
    expect(screen.getByText("00:30")).toBeInTheDocument();
    expect(screen.getByText("05:00")).toBeInTheDocument();
  });

  it("shows the degraded error state and recovers via retry", async () => {
    usePlayerStore.setState({ error: "播放失败：部分网络或地区可能无法访问，去 B站 看原视频", loading: false });
    const user = userEvent.setup();
    renderAt("/player");
    expect(await screen.findByText(/播放失败：/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(usePlayerStore.getState().error).toBeNull();
  });
});
