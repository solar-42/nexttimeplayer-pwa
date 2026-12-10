import type { EventRecord } from "@nexttimeplayer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { biliApi } from "../lib/bili";
import { db } from "../lib/db";
import { getPlayerAudio, restoreQueueFromSession, usePlayerStore } from "../lib/playerStore";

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

beforeEach(async () => {
  vi.clearAllMocks();
  await db.settings.clear();
  sessionStorage.clear();
  usePlayerStore.setState({
    eventId: null,
    eventTitle: "",
    queue: [],
    currentIndex: -1,
    playing: false,
    loading: false,
    position: 0,
    duration: 0,
    buffered: 0,
    error: null,
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(async () => {
  // loadCurrent 是 fire-and-forget（播放源异步装载）。settings 读取按 IndexedDB 请求顺序结算，
  // 这里追加一次读取，确保挂起的装载链在 mock 还原前完成，避免泄漏到真实 media API 或下一个用例。
  await db.settings.get(1);
  vi.restoreAllMocks();
});

describe("playerStore", () => {
  it("builds the queue on setlist order and starts the first track", async () => {
    await usePlayerStore.getState().playEvent(event);
    const state = usePlayerStore.getState();
    expect(state.queue.map((t) => t.title)).toEqual(["秋酿", "云烟成雨"]);
    expect(state.currentIndex).toBe(0);
    expect(state.eventTitle).toBe("长春站巡演");
    // 播放源在 loadCurrent 中异步装载（settings 读取是 IndexedDB 操作），需等待
    await vi.waitFor(() => expect(getPlayerAudio().src).toContain("cid=222"));
  });

  it("resolves links through the bili api", async () => {
    await usePlayerStore.getState().playEvent(event);
    expect(biliApi.resolve).toHaveBeenCalledWith("https://www.bilibili.com/video/BV1Md4y1T7VW/");
  });

  it("advances to the next track when the current one ends", async () => {
    await usePlayerStore.getState().playEvent(event);
    getPlayerAudio().dispatchEvent(new Event("ended"));
    await vi.waitFor(() => expect(usePlayerStore.getState().currentIndex).toBe(1));
    await vi.waitFor(() => expect(getPlayerAudio().src).toContain("cid=111"));
  });

  it("toggles playback through the singleton audio element", async () => {
    await usePlayerStore.getState().playEvent(event);
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();
    usePlayerStore.getState().toggle();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
  });

  it("clamps seeks into the track duration", async () => {
    await usePlayerStore.getState().playEvent(event);
    usePlayerStore.setState({ duration: 300 });
    usePlayerStore.getState().seek(999);
    expect(getPlayerAudio().currentTime).toBe(300);
    usePlayerStore.getState().seek(-5);
    expect(getPlayerAudio().currentTime).toBe(0);
  });

  it("persists the queue snapshot into sessionStorage", async () => {
    await usePlayerStore.getState().playEvent(event);
    const raw = sessionStorage.getItem("ntp.playerQueue.v1");
    expect(raw).not.toBeNull();
    const snapshot = JSON.parse(raw ?? "{}") as { eventId: string; queue: unknown[] };
    expect(snapshot.eventId).toBe(event.id);
    expect(snapshot.queue).toHaveLength(2);
  });

  it("restores the queue without auto-resuming playback", async () => {
    await usePlayerStore.getState().playEvent(event);
    const playCalls = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
    usePlayerStore.setState({
      eventId: null,
      eventTitle: "",
      queue: [],
      currentIndex: -1,
      playing: false,
      loading: false,
      position: 0,
      duration: 0,
      buffered: 0,
      error: null,
    });
    restoreQueueFromSession();
    const state = usePlayerStore.getState();
    expect(state.queue).toHaveLength(2);
    expect(state.currentIndex).toBe(0);
    expect(vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length).toBe(playCalls);
  });
});
