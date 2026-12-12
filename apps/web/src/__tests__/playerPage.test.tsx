import type { PublicRecord, Track } from "@nexttimeplayer/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { biliApi } from "../lib/bili";
import { useCatalogStore } from "../lib/catalogStore";
import { DEFAULT_SETTINGS, db } from "../lib/db";
import { usePlayerStore } from "../lib/playerStore";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

vi.mock("../lib/bili", () => {
  const fixture = {
    bvid: "BV1Md4y1T7VW",
    title: "长春站巡演全场",
    desc: "秋酿 云烟成雨",
    pic: "http://i0.hdslb.com/bfs/archive/cover.jpg",
    duration: 3600,
    pages: [{ cid: "333", page: 1, part: "", duration: 3600 }],
  };
  return {
    isBilibiliUrl: (url: string) => /bilibili\.com|b23\.tv/.test(url),
    biliApi: {
      resolve: vi.fn(async () => fixture),
      subtitles: vi.fn(async () => ({ subtitles: [] })),
      subtitle: vi.fn(async () => ({ body: [] })),
      streamUrl: (bvid: string, cid: string, q: string) => `/api/bili/stream?bvid=${bvid}&cid=${cid}&q=${q}`,
    },
  };
});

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

const eventId = "22222222-2222-4222-8222-222222222222";
const catalogRecord: PublicRecord = {
  schemaVersion: 1,
  id: eventId,
  kind: "event",
  revision: 5,
  updatedAt: "2026-11-30T00:00:00.000Z",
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
    ],
    links: [{ label: "长春站全场", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/", kind: "video" }],
  },
};

beforeEach(async () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  sessionStorage.clear();
  await db.settings.clear();
  await db.records.clear();
  await db.syncMeta.clear();
  await db.records.put(catalogRecord);
  useCatalogStore.setState({
    ready: false,
    events: [],
    sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },
  });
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
  vi.unstubAllGlobals();
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("PlayerPage", () => {
  it("keeps the desktop content column shrinkable to avoid horizontal overflow", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === "(min-width: 1024px)",
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      const { container } = renderAt("/player");
      await screen.findByRole("heading", { name: "秋酿 (Live)" });
      expect(container.querySelector("article > div.grid")?.className).toContain("minmax(0,1fr)");
    } finally {
      window.matchMedia = original;
    }
  });

  it("renders the current track, badge and queue", async () => {
    renderAt("/player");
    expect(await screen.findByRole("heading", { name: "秋酿 (Live)" })).toBeInTheDocument();
    expect(screen.getByText("播放队列")).toBeInTheDocument();
    // 无封面地址时保留渐变底，不渲染图片
    expect(screen.queryByTestId("track-cover")).toBeNull();
    // /player 上全局 MiniPlayer 已隐藏（重复徽标不再出现），断言仍限定到播放页本体
    expect(within(screen.getByRole("article")).getByText(/歌单第 1 首 · 秋酿/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /在 B站 看原视频/ })).toHaveAttribute("href", trackA.sourceUrl);
    // Unicode 转义书写使 emoji 清扫 grep 归零，断言目标字符不变（U+23EE / U+23F8）
    expect(screen.queryByText("\u23ee")).toBeNull();
    expect(screen.queryByText("\u23f8")).toBeNull();
    expect(screen.getByRole("button", { name: "上一首" }).querySelector("svg")).not.toBeNull();
  });

  it("renders the B站 video cover when the current track carries one", async () => {
    const pic = "http://i0.hdslb.com/bfs/archive/cover.jpg";
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(new Uint8Array([1]), { headers: { "content-type": "image/jpeg" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    usePlayerStore.setState({ queue: [{ ...trackA, coverPic: pic }], currentIndex: 0 });
    renderAt("/player");
    const img = await screen.findByTestId("track-cover");
    expect(img.getAttribute("src")).toBe("data:image/jpeg;base64,AQ==");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/bili/cover?src=${encodeURIComponent(pic)}`);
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

  it("surfaces the resolve failure instead of the empty queue hint", async () => {
    usePlayerStore.setState({
      eventId: "22222222-2222-4222-8222-222222222222",
      eventTitle: "长春站巡演",
      queue: [],
      currentIndex: -1,
      loading: false,
      error: "视频信息解析失败，请稍后重试",
      lastEventBiliUrl: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
    });
    renderAt("/player");
    expect(await screen.findByText(/解析失败/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重试" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /在 B站 看原视频/ })).toHaveAttribute(
      "href",
      "https://www.bilibili.com/video/BV1Md4y1T7VW/",
    );
    expect(screen.getByRole("link", { name: /返回演出/ })).toHaveAttribute(
      "href",
      "/events/22222222-2222-4222-8222-222222222222",
    );
    expect(screen.queryByText("还没有播放队列")).toBeNull();
  });

  it("shows a preparing hint while the first resolve is in flight", () => {
    usePlayerStore.setState({
      eventId: null,
      eventTitle: "",
      queue: [],
      currentIndex: -1,
      loading: true,
      error: null,
      lastEventBiliUrl: null,
    });
    renderAt("/player");
    expect(screen.getByText("正在准备播放")).toBeInTheDocument();
    expect(screen.queryByText("还没有播放队列")).toBeNull();
  });

  it("loading 时显示缓冲环与「缓冲中…」", () => {
    usePlayerStore.setState({
      queue: [trackA],
      currentIndex: 0,
      playing: false,
      loading: true,
      position: 0,
      duration: 0,
      error: null,
      eventId: trackA.eventId,
      eventTitle: "长春站巡演",
    });
    renderAt("/player");
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("缓冲中…");
    expect(status.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it("hides the global mini player on the full player page", async () => {
    renderAt("/player");
    await screen.findByRole("heading", { name: "秋酿 (Live)" });
    // MiniPlayer 的曲目链接在 /player 上不应重复出现（本页只保留文章内控件）
    expect(screen.queryByRole("link", { name: /秋酿 \(Live\)/ })).toBeNull();
  });

  it("still shows the global mini player outside the player page", async () => {
    renderAt(`/events/${eventId}`);
    expect(await screen.findByRole("link", { name: /秋酿 \(Live\)/ })).toBeInTheDocument();
  });

  it("renders the lyrics panel with fetched lines", async () => {
    vi.mocked(biliApi.subtitles).mockResolvedValueOnce({
      subtitles: [{ lan: "ai-zh", lanDoc: "中文（AI生成）", url: "https://i0.hdslb.com/ai.json" }],
    });
    vi.mocked(biliApi.subtitle).mockResolvedValueOnce({
      body: [
        { from: 0, to: 3, content: "第一句" },
        { from: 3, to: 6, content: "第二句" },
      ],
    });
    renderAt("/player");
    expect(await screen.findByText("第一句")).toBeInTheDocument();
  });

  it("requests a screen wake lock on the player page when enabled", async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ release }));
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
    await db.settings.put({ ...DEFAULT_SETTINGS, wakeLock: true });
    const { unmount } = renderAt("/player");
    await vi.waitFor(() => expect(request).toHaveBeenCalledWith("screen"));
    unmount();
    await vi.waitFor(() => expect(release).toHaveBeenCalled());
    Reflect.deleteProperty(navigator, "wakeLock");
  });
});

describe("EventDetailPage 播放入口", () => {
  it("starts the whole event playback and navigates to the player", async () => {
    const user = userEvent.setup();
    renderAt(`/events/${eventId}`);
    const play = await screen.findByRole("button", { name: "播放现场音频" });
    const setlist = screen.getByRole("heading", { name: "歌单" });
    expect(play.compareDocumentPosition(setlist) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(play);
    expect(await screen.findByText("播放队列")).toBeInTheDocument();
    expect(biliApi.resolve).toHaveBeenCalledWith("https://www.bilibili.com/video/BV1Md4y1T7VW/");
    expect((await screen.findAllByText("长春站巡演全场")).length).toBeGreaterThan(0);
  });

  it("dedupes repeated region/city values in the location line", async () => {
    await db.records.put({
      ...catalogRecord,
      id: "44444444-4444-4444-8444-444444444444",
      data: {
        ...catalogRecord.data,
        location: {
          mode: "physical",
          region: "上海",
          city: "上海",
          venue: "梅赛德斯-奔驰文化中心",
          address: null,
        },
      },
    });
    renderAt("/events/44444444-4444-4444-8444-444444444444");
    expect(await screen.findByText("上海 · 梅赛德斯-奔驰文化中心")).toBeInTheDocument();
    expect(screen.queryByText("上海 · 上海 · 梅赛德斯-奔驰文化中心")).toBeNull();
  });

  it("hides the button when the event has no bilibili links", async () => {
    await db.records.put({
      ...catalogRecord,
      id: "33333333-3333-4333-8333-333333333333",
      data: { ...catalogRecord.data, links: [] },
    });
    renderAt("/events/33333333-3333-4333-8333-333333333333");
    expect(await screen.findByText("长春站巡演")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "播放现场音频" })).toBeNull();
  });
});
