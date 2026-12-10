import type { Track } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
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

describe("MiniPlayer", () => {
  it("shows the current track with its setlist badge", async () => {
    renderAt("/");
    expect(await screen.findByText("秋酿 (Live)")).toBeInTheDocument();
    expect(screen.getByText(/歌单第 1 首 · 秋酿/)).toBeInTheDocument();
  });

  it("toggles playback from the bar", async () => {
    const user = userEvent.setup();
    renderAt("/");
    await user.click(await screen.findByLabelText("播放"));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalled());
  });

  it("advances the queue", async () => {
    const user = userEvent.setup();
    renderAt("/");
    await user.click(await screen.findByLabelText("下一首"));
    await vi.waitFor(() => expect(usePlayerStore.getState().currentIndex).toBe(1));
  });

  it("links to the full player page", async () => {
    renderAt("/");
    // /player 路由在 Task 9 落地，此处只断言链接目标，避免依赖尚未注册的路由
    const link = await screen.findByRole("link", { name: /秋酿/ });
    expect(link).toHaveAttribute("href", "/player");
  });
});
