import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventTracks } from "../components/EventTracks";
import { audioCacheKey, cacheTrack, deleteTrack, PLAYBACK_HAS_PRIORITY } from "../lib/audioCache";
import { biliApi } from "../lib/bili";
import { db } from "../lib/db";
import { usePlayerStore } from "../lib/playerStore";

vi.mock("../lib/bili", () => {
  const fixture = {
    bvid: "BV1Md4y1T7VW",
    title: "长春站巡演全场",
    desc: "",
    duration: 600,
    pages: [
      { cid: "111", page: 1, part: "云烟成雨", duration: 300 },
      { cid: "222", page: 2, part: "秋酿", duration: 300 },
    ],
  };
  return {
    isBilibiliUrl: (url: string) => /bilibili\.com|b23\.tv/.test(url),
    biliApi: {
      resolve: vi.fn(async () => fixture),
      streamUrl: (bvid: string, cid: string, q: string) => `/api/bili/stream?bvid=${bvid}&cid=${cid}&q=${q}`,
    },
  };
});

vi.mock("../lib/audioCache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/audioCache")>();
  return {
    ...actual,
    cacheTrack: vi.fn(async () => ({})),
    deleteTrack: vi.fn(async () => undefined),
  };
});

const event: EventRecord = {
  schemaVersion: 1,
  id: "11111111-1111-4111-8111-111111111111",
  kind: "event",
  revision: 1,
  updatedAt: "2026-01-01T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "巡演",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO", address: null },
    setlistStatus: "partial",
    setlist: [
      { id: "49307814-94f9-5696-b157-decd1cfc3a2e", position: 1, section: "main", parts: [{ title: "秋酿" }] },
      { id: "5b2f1f7e-9a7e-4cbd-8f5a-2c9f0d1a3b4c", position: 2, section: "main", parts: [{ title: "云烟成雨" }] },
    ],
    links: [{ label: "长春站全场", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/", kind: "video" }],
  },
};

function renderTracks() {
  return render(
    <MemoryRouter initialEntries={[`/events/${event.id}`]}>
      <Routes>
        <Route path="/player" element={<p>player-page</p>} />
        <Route path="*" element={<EventTracks event={event} />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  await db.audioCache.clear();
});

afterEach(() => {
  usePlayerStore.getState().stop();
  vi.restoreAllMocks();
});

describe("EventTracks", () => {
  it("renders the resolved track list", async () => {
    renderTracks();
    expect(await screen.findByText("云烟成雨")).toBeInTheDocument();
    expect(screen.getByText("秋酿")).toBeInTheDocument();
  });

  it("caches a single track and marks it cached", async () => {
    const user = userEvent.setup();
    renderTracks();
    const buttons = await screen.findAllByRole("button", { name: /^缓存 / });
    await user.click(buttons[0]!);
    await waitFor(() =>
      expect(vi.mocked(cacheTrack)).toHaveBeenCalledWith(
        expect.objectContaining({ bvid: "BV1Md4y1T7VW", eventId: event.id }),
        expect.anything(),
      ),
    );
    expect(await screen.findByText("已缓存")).toBeInTheDocument();
  });

  it("shows why caching was interrupted and leaves the track available to retry", async () => {
    vi.mocked(cacheTrack).mockRejectedValueOnce(new DOMException(PLAYBACK_HAS_PRIORITY, "AbortError"));
    const user = userEvent.setup();
    renderTracks();
    const cacheButton = await screen.findByRole("button", { name: "缓存 秋酿" });
    await user.click(cacheButton);
    expect(await screen.findByText("播放优先，暂停后可缓存")).toBeInTheDocument();
    expect(cacheButton).toBeEnabled();
  });

  it("plays a cached track by clicking it and opens the player page", async () => {
    await db.audioCache.put({
      key: audioCacheKey("BV1Md4y1T7VW", "222"),
      bvid: "BV1Md4y1T7VW",
      cid: "222",
      title: "秋酿",
      eventId: event.id,
      bytes: 1,
      cachedAt: 1,
    });
    const user = userEvent.setup();
    renderTracks();
    await user.click(await screen.findByRole("button", { name: "播放 秋酿" }));
    expect(await screen.findByText("player-page")).toBeInTheDocument();
    const state = usePlayerStore.getState();
    expect(state.eventId).toBe(event.id);
    expect(state.queue).toHaveLength(2);
    expect(state.queue[state.currentIndex]?.cid).toBe("222");
  });

  it("skips already cached tracks in the cache-all action", async () => {
    await db.audioCache.put({
      key: audioCacheKey("BV1Md4y1T7VW", "111"),
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      title: "云烟成雨",
      eventId: event.id,
      bytes: 1,
      cachedAt: 1,
    });
    const user = userEvent.setup();
    renderTracks();
    await screen.findByText("已缓存");
    await user.click(screen.getByRole("button", { name: "整场缓存" }));
    await waitFor(() => expect(vi.mocked(cacheTrack)).toHaveBeenCalledTimes(1));
    expect(vi.mocked(cacheTrack).mock.calls[0]?.[0]).toMatchObject({ cid: "222" });
  });

  it("greys out uncached tracks and disables caching while offline", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    renderTracks();
    expect(await screen.findAllByText("需联网")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "整场缓存" })).toBeDisabled();
  });

  it("falls back to cached rows when resolving fails offline and deletes them offline", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    vi.mocked(biliApi.resolve).mockRejectedValueOnce(new Error("resolve -> offline"));
    const key = audioCacheKey("BV1Md4y1T7VW", "111");
    await db.audioCache.put({
      key,
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      title: "云烟成雨",
      eventId: event.id,
      bytes: 10,
      cachedAt: 1,
    });
    const user = userEvent.setup();
    renderTracks();
    expect(await screen.findByText("未能解析在线曲目，仅显示已缓存曲目")).toBeInTheDocument();
    // 已缓存曲目仍可见、可删除（离线回退列表完全来自本地缓存）
    expect(await screen.findByRole("button", { name: "播放 云烟成雨" })).toBeEnabled();
    expect(screen.getByText("已缓存")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^删除 / }));
    await waitFor(() => expect(vi.mocked(deleteTrack)).toHaveBeenCalledWith(key));
    await waitFor(() => expect(screen.queryByText("云烟成雨")).not.toBeInTheDocument());
  });

  it("keeps the resolve error message when nothing is cached offline", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    vi.mocked(biliApi.resolve).mockRejectedValueOnce(new Error("resolve -> offline"));
    renderTracks();
    expect(await screen.findByText("视频信息解析失败，暂时无法缓存")).toBeInTheDocument();
    expect(screen.queryByText("未能解析在线曲目，仅显示已缓存曲目")).not.toBeInTheDocument();
  });
});
