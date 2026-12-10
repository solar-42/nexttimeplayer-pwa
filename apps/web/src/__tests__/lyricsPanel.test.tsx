import type { EventRecord, Track } from "@nexttimeplayer/shared";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LyricsPanel } from "../components/LyricsPanel";
import { useCatalogStore } from "../lib/catalogStore";
import { DEFAULT_SETTINGS, db } from "../lib/db";
import { getPlayerAudio, usePlayerStore } from "../lib/playerStore";

vi.mock("../lib/bili", () => ({
  isBilibiliUrl: (url: string) => /bilibili\.com|b23\.tv/.test(url),
  biliApi: {
    resolve: vi.fn(),
    streamUrl: (bvid: string, cid: string, q: string) => `/api/bili/stream?bvid=${bvid}&cid=${cid}&q=${q}`,
    subtitles: vi.fn(async () => ({
      subtitles: [
        { lan: "zh-CN", lanDoc: "中文（中国）", url: "https://i0.hdslb.com/zh.json" },
        { lan: "ai-zh", lanDoc: "中文（AI生成）", url: "https://i0.hdslb.com/ai.json" },
      ],
    })),
    subtitle: vi.fn(async () => ({
      body: [
        { from: 0, to: 3, content: "第一句" },
        { from: 3, to: 6, content: "第二句" },
      ],
    })),
  },
}));

const { biliApi } = await import("../lib/bili");

const trackA: Track = {
  trackKey: "BV1Md4y1T7VW:111",
  bvid: "BV1Md4y1T7VW",
  cid: "111",
  page: 1,
  title: "秋酿",
  durationSeconds: 300,
  eventId: "11111111-1111-4111-8111-111111111111",
  sourceIndex: 0,
  sourceLabel: "长春站全场",
  sourceUrl: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
  setlistMatch: null,
};
const trackB: Track = { ...trackA, trackKey: "BV1Md4y1T7VW:222", cid: "222", page: 2, title: "云烟成雨" };

const eventRecord: EventRecord = {
  schemaVersion: 1,
  id: trackA.eventId,
  kind: "event",
  revision: 1,
  updatedAt: "2026-01-01T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO", address: null },
    setlistStatus: "partial",
    setlist: [
      { id: "49307814-94f9-5696-b157-decd1cfc3a2e", position: 1, section: "main", parts: [{ title: "秋酿" }] },
      { id: "5b2f1f7e-9a7e-4cbd-8f5a-2c9f0d1a3b4c", position: 2, section: "main", parts: [{ title: "云烟成雨" }] },
    ],
    links: [],
  },
};

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  await db.settings.clear();
  await db.lyricsCache.clear();
  useCatalogStore.setState({ ready: true, events: [eventRecord] });
  usePlayerStore.setState({
    eventId: trackA.eventId,
    eventTitle: "长春站巡演",
    queue: [trackA, trackB],
    currentIndex: 0,
    playing: false,
    loading: false,
    position: 0,
    duration: 300,
    buffered: 0,
    error: null,
  });
});

describe("LyricsPanel", () => {
  it("renders synced lines and highlights the current one", async () => {
    render(<LyricsPanel track={trackA} />);
    expect(await screen.findByText("第一句")).toBeInTheDocument();
    usePlayerStore.setState({ position: 4 });
    const second = await screen.findByText("第二句");
    expect(second).toHaveAttribute("aria-current", "true");
    expect(second.className).toContain("text-accent");
  });

  it("seeks to a line when clicked", async () => {
    const user = userEvent.setup();
    render(<LyricsPanel track={trackA} />);
    await user.click(await screen.findByText("第二句"));
    expect(getPlayerAudio().currentTime).toBe(3);
  });

  it("degrades to pages and setlist when no subtitle tracks exist", async () => {
    vi.mocked(biliApi.subtitles).mockResolvedValueOnce({ subtitles: [] });
    render(<LyricsPanel track={trackA} />);
    expect(await screen.findByText("未获取到字幕")).toBeInTheDocument();
    expect(screen.getByText(/歌单：秋酿 · 云烟成雨/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "云烟成雨" })).toBeInTheDocument();
  });

  it("retries fetching subtitles from the degradation view", async () => {
    const user = userEvent.setup();
    vi.mocked(biliApi.subtitles).mockResolvedValueOnce({ subtitles: [] });
    render(<LyricsPanel track={trackA} />);
    await screen.findByText("未获取到字幕");
    expect(vi.mocked(biliApi.subtitles)).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "重试获取字幕" }));
    await vi.waitFor(() => expect(vi.mocked(biliApi.subtitles)).toHaveBeenCalledTimes(2));
  });

  it("differentiates a possibly expired cookie", async () => {
    await db.settings.put({ ...DEFAULT_SETTINGS, biliCookie: "SESSDATA=old" });
    vi.mocked(biliApi.subtitles).mockResolvedValueOnce({ subtitles: [] });
    render(<LyricsPanel track={trackA} />);
    expect(await screen.findByText(/可能需要重新登录 B站 或该视频无字幕/)).toBeInTheDocument();
  });

  it("refreshes subtitles forcefully", async () => {
    const user = userEvent.setup();
    render(<LyricsPanel track={trackA} />);
    await screen.findByText("第一句");
    await user.click(screen.getByRole("button", { name: "刷新字幕" }));
    await vi.waitFor(() => expect(vi.mocked(biliApi.subtitle)).toHaveBeenCalledTimes(2));
  });

  it("ignores a stale subtitle response that settles after the track changes", async () => {
    const user = userEvent.setup();
    // 缓存写入同步结算，使陈旧请求的整条链路只剩微任务，可在 act 内确定性冲刷
    const putSpy = vi.spyOn(db.lyricsCache, "put").mockResolvedValue(`${trackA.bvid}:${trackA.cid}:ai-zh`);
    const stale: { resolve: ((value: Awaited<ReturnType<typeof biliApi.subtitle>>) => void) | null } = {
      resolve: null,
    };
    vi.mocked(biliApi.subtitle)
      .mockResolvedValueOnce({
        body: [
          { from: 0, to: 3, content: "第一句" },
          { from: 3, to: 6, content: "第二句" },
        ],
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            stale.resolve = resolve;
          }),
      )
      .mockResolvedValueOnce({ body: [{ from: 0, to: 5, content: "B句" }] });
    try {
      const view = render(<LyricsPanel track={trackA} />);
      await screen.findByText("第一句");
      await user.click(screen.getByRole("button", { name: "刷新字幕" }));
      await vi.waitFor(() => expect(vi.mocked(biliApi.subtitle)).toHaveBeenCalledTimes(2));
      view.rerender(<LyricsPanel track={trackB} />);
      expect(await screen.findByText("B句")).toBeInTheDocument();
      if (stale.resolve === null) throw new Error("刷新请求未挂起");
      const resolveStale = stale.resolve;
      await act(async () => {
        resolveStale({ body: [{ from: 0, to: 4, content: "旧句" }] });
      });
      expect(screen.queryByText("旧句")).not.toBeInTheDocument();
      expect(screen.getByText("B句")).toBeInTheDocument();
    } finally {
      putSpy.mockRestore();
    }
  });

  it("keeps lyric line buttons at the 44px touch target", async () => {
    render(<LyricsPanel track={trackA} />);
    const line = await screen.findByText("第一句");
    expect(line.className).toContain("min-h-11");
  });

  it("remembers a manual subtitle track choice", async () => {
    const user = userEvent.setup();
    render(<LyricsPanel track={trackA} />);
    await screen.findByText("第一句");
    await user.selectOptions(screen.getByLabelText("字幕轨"), "zh-CN");
    await vi.waitFor(() =>
      expect(vi.mocked(biliApi.subtitle)).toHaveBeenLastCalledWith("https://i0.hdslb.com/zh.json"),
    );
    expect(localStorage.getItem("ntp.lyricTrackPref.v1")).toContain("zh-CN");
  });
});
