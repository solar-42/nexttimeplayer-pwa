import type { BiliResolveResponse, EventRecord } from "@nexttimeplayer/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audioCacheKey, cacheTrack, getCachedMeta } from "../lib/audioCache";
import { biliApi } from "../lib/bili";
import { DEFAULT_SETTINGS, db } from "../lib/db";
import { getPlayerAudio, PLAYER_TIMINGS, restoreQueueFromSession, usePlayerStore } from "../lib/playerStore";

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
  // listCached / audioCacheKey 走真实实现（冷启动回退要读 Dexie 播种行），
  // 仅把网络/缓存写入相关的两个入口替换为可控 mock
  const actual = await importOriginal<typeof import("../lib/audioCache")>();
  return {
    ...actual,
    getCachedMeta: vi.fn(async () => undefined),
    cacheTrack: vi.fn(async () => ({})),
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
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  usePlayerStore.getState().stop();
  await db.settings.clear();
  await db.audioCache.clear();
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
});

afterEach(() => {
  usePlayerStore.getState().stop();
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
    // 播放源在 loadCurrent 中异步装载；等待 src 就绪，toggle 才会走 play/pause 分支
    await vi.waitFor(() => expect(getPlayerAudio().src).toContain("cid=222"));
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

describe("播放降级与 Media Session", () => {
  afterEach(() => {
    PLAYER_TIMINGS.watchdogMs = 15_000;
  });

  it("retries the online stream and reports failure when it never produces data", async () => {
    PLAYER_TIMINGS.watchdogMs = 20;
    await usePlayerStore.getState().playEvent(event);
    // 卡顿重试在线 Range 流，不应另开整轨下载
    await new Promise((resolve) => setTimeout(resolve, 70));
    expect(vi.mocked(cacheTrack)).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(usePlayerStore.getState().error).toContain("B站"));
  });

  it("reports a stalled stream even when play() never settles", async () => {
    PLAYER_TIMINGS.watchdogMs = 100;
    // 覆盖 beforeEach 的 play mock：流卡住时 play() 的 promise 永不结算
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(() => new Promise<void>(() => {}));
    await usePlayerStore.getState().playEvent(event);
    // play() 挂起期间看门狗仍须已武装，重试一次后应失败且不启动整轨下载
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(vi.mocked(cacheTrack)).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(usePlayerStore.getState().error).toContain("B站"));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2);
  });

  it("does not restart healthy playback when a late watchdog fires", async () => {
    PLAYER_TIMINGS.watchdogMs = 100;
    const audio = getPlayerAudio();
    await usePlayerStore.getState().playEvent(event);
    // 数据已就绪：先强制 readyState，确保即便定时器幸存，看门狗回调也会放行健康播放
    Object.defineProperty(audio, "readyState", { configurable: true, get: () => HTMLMediaElement.HAVE_FUTURE_DATA });
    try {
      await vi.waitFor(() => expect(audio.src).toContain("cid=222"));
      // 不派发 canplay：让定时器真正到点，验证 forced readyState 使看门狗放行
      //（canplay 会提前清掉看门狗，使 readyState 早退分支从未真正执行）；play 仅置 playing=true
      audio.dispatchEvent(new Event("play"));
      const loadCallsAfterStart = vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length;
      await new Promise((resolve) => setTimeout(resolve, 150));
      // 曲目只装载一次：超过 watchdogMs 后不得重载、不得进入 error（无 canplay 时 loading 保持 true，故不断言）
      expect(vi.mocked(HTMLMediaElement.prototype.load).mock.calls.length).toBe(loadCallsAfterStart);
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
      expect(usePlayerStore.getState().error).toBeNull();
      expect(usePlayerStore.getState().playing).toBe(true);
    } finally {
      Reflect.deleteProperty(audio, "readyState");
    }
  });

  it("keeps waiting while the buffer keeps growing instead of failing", async () => {
    PLAYER_TIMINGS.watchdogMs = 20;
    const audio = getPlayerAudio();
    // Safari 逐段拉流：数据在推进但迟迟不到 canplay，看门狗不得判死
    Object.defineProperty(audio, "readyState", { configurable: true, get: () => HTMLMediaElement.HAVE_NOTHING });
    const startedAt = Date.now();
    Object.defineProperty(audio, "buffered", {
      configurable: true,
      get: () =>
        ({
          length: 1,
          start: () => 0,
          end: () => Math.floor((Date.now() - startedAt) / 5) + 1,
        }) as unknown as TimeRanges,
    });
    try {
      await usePlayerStore.getState().playEvent(event);
      await new Promise((resolve) => setTimeout(resolve, 130));
      expect(usePlayerStore.getState().error).toBeNull();
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(audio, "buffered");
      Reflect.deleteProperty(audio, "readyState");
    }
  });

  it("retries once on an audio error event, then degrades and can retry manually", async () => {
    await usePlayerStore.getState().playEvent(event);
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1));
    getPlayerAudio().dispatchEvent(new Event("error"));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2));
    getPlayerAudio().dispatchEvent(new Event("error"));
    // 二次报错直接展示失败，不启动整轨下载
    expect(vi.mocked(cacheTrack)).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(usePlayerStore.getState().error).toContain("B站"));
    usePlayerStore.getState().retry();
    expect(usePlayerStore.getState().error).toBeNull();
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(3));
  });

  it("treats autoplay denial (NotAllowedError) as gesture policy, not a stream failure", async () => {
    PLAYER_TIMINGS.watchdogMs = 20;
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValue(
      new DOMException("blocked by gesture policy", "NotAllowedError"),
    );
    await usePlayerStore.getState().playEvent(event);
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 80));
    const state = usePlayerStore.getState();
    expect(state.error).toBeNull();
    expect(state.loading).toBe(false);
    // 看门狗已被清除：不得触发重试播放
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1);
    // 手动恢复播放后错误横幅清除
    usePlayerStore.setState({ error: "旧错误" });
    getPlayerAudio().dispatchEvent(new Event("play"));
    expect(usePlayerStore.getState().error).toBeNull();
  });

  it("publishes media session metadata and handlers", async () => {
    const handlers = new Map<string, (details: MediaSessionActionDetails) => void>();
    Object.defineProperty(navigator, "mediaSession", {
      configurable: true,
      value: {
        metadata: null,
        setActionHandler: (action: string, handler: (details: MediaSessionActionDetails) => void) =>
          handlers.set(action, handler),
      },
    });
    class FakeMediaMetadata {
      constructor(init: MediaMetadataInit) {
        Object.assign(this, init as object);
      }
    }
    (globalThis as { MediaMetadata?: unknown }).MediaMetadata = FakeMediaMetadata;
    try {
      await usePlayerStore.getState().playEvent(event);
      const metadata = navigator.mediaSession.metadata as unknown as { title: string; artist: string; album: string };
      expect(metadata.title).toBe("秋酿");
      expect(metadata.artist).toBe("房东的猫");
      expect(metadata.album).toBe("长春站巡演");
      handlers.get("nexttrack")?.({ action: "nexttrack" } as MediaSessionActionDetails);
      await vi.waitFor(() => expect(usePlayerStore.getState().currentIndex).toBe(1));
    } finally {
      Object.defineProperty(navigator, "mediaSession", { configurable: true, value: undefined });
      (globalThis as { MediaMetadata?: unknown }).MediaMetadata = undefined;
    }
  });
});

describe("在线流卡死恢复", () => {
  afterEach(() => {
    PLAYER_TIMINGS.watchdogMs = 15_000;
  });

  it("keeps the online source when the stream stalls with zero buffered data", async () => {
    PLAYER_TIMINGS.watchdogMs = 20;
    await usePlayerStore.getState().playEvent(event, 0);
    await new Promise((resolve) => setTimeout(resolve, 70));
    expect(getPlayerAudio().src).toContain("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=222");
    expect(cacheTrack).not.toHaveBeenCalled();
  });

  it("restores the playhead after reloading a stalled online stream", async () => {
    const audio = getPlayerAudio();
    // canplay 后看门狗转入 currentTime 卡死监测：缩短其时序并模拟播放意图
    PLAYER_TIMINGS.stallMs = 20;
    PLAYER_TIMINGS.stallCheckMs = 10;
    Object.defineProperty(audio, "paused", { configurable: true, get: () => false });
    await usePlayerStore.getState().playEvent(event, 0);
    await vi.waitFor(() => expect(audio.src).toContain("cid=222"));
    audio.dispatchEvent(new Event("canplay"));
    audio.currentTime = 83;
    const loadCalls = vi.mocked(audio.load).mock.calls.length;
    vi.mocked(audio.load).mockImplementation(() => { audio.currentTime = 0; });
    audio.dispatchEvent(new Event("waiting"));
    await vi.waitFor(() => expect(vi.mocked(audio.load).mock.calls.length).toBeGreaterThan(loadCalls));
    expect(audio.currentTime).toBe(0);
    audio.dispatchEvent(new Event("loadedmetadata"));
    expect(audio.currentTime).toBe(83);
    audio.currentTime = 0;
    audio.dispatchEvent(new Event("playing"));
    expect(cacheTrack).not.toHaveBeenCalled();
    Reflect.deleteProperty(audio, "paused");
    PLAYER_TIMINGS.stallMs = 8_000;
    PLAYER_TIMINGS.stallCheckMs = 1_000;
  });

  it("fails a mid-stream stall after one online retry", async () => {
    PLAYER_TIMINGS.watchdogMs = 20;
    const audio = getPlayerAudio();
    // 缓冲停在中段不再增长，且已消耗过一次 audio.load() 重试预算
    Object.defineProperty(audio, "readyState", { configurable: true, get: () => HTMLMediaElement.HAVE_NOTHING });
    Object.defineProperty(audio, "buffered", {
      configurable: true,
      get: () => ({ length: 1, start: () => 0, end: () => 1 }) as unknown as TimeRanges,
    });
    try {
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() => expect(usePlayerStore.getState().error).toContain("B站"));
      expect(getPlayerAudio().src).toContain("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=222");
      expect(vi.mocked(cacheTrack)).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(audio, "buffered");
      Reflect.deleteProperty(audio, "readyState");
    }
  });

  it("reports failure after two media errors without starting a full download", async () => {
    await usePlayerStore.getState().playEvent(event, 0);
    await vi.waitFor(() => expect(getPlayerAudio().src).toContain("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=222"));
    getPlayerAudio().dispatchEvent(new Event("error"));
    await vi.waitFor(() => expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(2));
    getPlayerAudio().dispatchEvent(new Event("error"));
    await vi.waitFor(() => expect(usePlayerStore.getState().error).toContain("B站"));
    expect(cacheTrack).not.toHaveBeenCalled();
  });
});

describe("并发播放与恢复桥接", () => {
  const secondEvent: EventRecord = {
    ...event,
    id: "22222222-2222-4222-8222-222222222222",
    data: {
      ...event.data,
      title: "第二场",
      links: [{ label: "第二场全场", url: "https://www.bilibili.com/video/BV1xx411c7mD/", kind: "video" }],
    },
  };
  const firstFixture: BiliResolveResponse = {
    bvid: "BV1Md4y1T7VW",
    title: "长春站巡演全场",
    desc: "",
    pic: "",
    duration: 600,
    pages: [
      { cid: "111", page: 1, part: "云烟成雨", duration: 300 },
      { cid: "222", page: 2, part: "秋酿", duration: 300 },
    ],
  };
  const secondFixture: BiliResolveResponse = {
    bvid: "BV1xx411c7mD",
    title: "另一场",
    desc: "",
    pic: "",
    duration: 100,
    pages: [{ cid: "999", page: 1, part: "秋酿", duration: 100 }],
  };

  function deferred() {
    let resolve!: (value: BiliResolveResponse) => void;
    const promise = new Promise<BiliResolveResponse>((r) => {
      resolve = r;
    });
    return { promise, resolve };
  }

  it("ignores a stale playEvent that resolves after a newer one", async () => {
    const firstDeferred = deferred();
    const secondDeferred = deferred();
    // 第一次调用的 resolve 最后才结算，模拟旧请求晚到
    vi.mocked(biliApi.resolve)
      .mockImplementationOnce(() => firstDeferred.promise)
      .mockImplementationOnce(() => secondDeferred.promise);

    const first = usePlayerStore.getState().playEvent(event);
    const second = usePlayerStore.getState().playEvent(secondEvent);
    expect(biliApi.resolve).toHaveBeenCalledTimes(2);
    secondDeferred.resolve(secondFixture);
    await second;
    firstDeferred.resolve(firstFixture);
    await first;

    const state = usePlayerStore.getState();
    expect(state.eventId).toBe(secondEvent.id);
    expect(state.eventTitle).toBe("第二场");
    expect(state.queue).toHaveLength(1);
    expect(state.queue[0]?.cid).toBe("999");
    await vi.waitFor(() => expect(getPlayerAudio().src).toContain("cid=999"));
  });

  it("keeps the newer playEvent when the older resolve settles first", async () => {
    const firstDeferred = deferred();
    const secondDeferred = deferred();
    vi.mocked(biliApi.resolve)
      .mockImplementationOnce(() => firstDeferred.promise)
      .mockImplementationOnce(() => secondDeferred.promise);

    const first = usePlayerStore.getState().playEvent(event);
    const second = usePlayerStore.getState().playEvent(secondEvent);
    expect(biliApi.resolve).toHaveBeenCalledTimes(2);
    // 镜像顺序：旧请求先结算并尝试提交，新请求后结算——最终仍须是新事件（严格最后意图优先）
    firstDeferred.resolve(firstFixture);
    await first;
    secondDeferred.resolve(secondFixture);
    await second;

    const state = usePlayerStore.getState();
    expect(state.eventId).toBe(secondEvent.id);
    expect(state.eventTitle).toBe("第二场");
    expect(state.queue).toHaveLength(1);
    expect(state.queue[0]?.cid).toBe("999");
    await vi.waitFor(() => expect(getPlayerAudio().src).toContain("cid=999"));
  });

  it("clears the old queue at playEvent entry and retries the last request after a failure", async () => {
    await usePlayerStore.getState().playEvent(event);
    vi.mocked(biliApi.resolve).mockRejectedValueOnce(new Error("resolve -> HTTP 502"));
    await usePlayerStore.getState().playEvent(secondEvent);
    const failed = usePlayerStore.getState();
    expect(failed.queue).toHaveLength(0);
    expect(failed.eventId).toBe(secondEvent.id);
    expect(failed.error).toContain("解析失败");
    expect(failed.lastEventBiliUrl).toBe("https://www.bilibili.com/video/BV1xx411c7mD/");
    vi.mocked(biliApi.resolve).mockResolvedValueOnce(secondFixture);
    usePlayerStore.getState().retryLastEvent();
    await vi.waitFor(() => expect(usePlayerStore.getState().queue).toHaveLength(1));
    expect(usePlayerStore.getState().eventId).toBe(secondEvent.id);
  });

  it("loads the current track when toggling a restored queue without an audio source", async () => {
    usePlayerStore.setState({
      eventId: event.id,
      eventTitle: event.data.title,
      queue: [
        {
          trackKey: "BV1Md4y1T7VW:222",
          bvid: "BV1Md4y1T7VW",
          cid: "222",
          page: 2,
          title: "秋酿",
          durationSeconds: 300,
          eventId: event.id,
          sourceIndex: 0,
          sourceLabel: "长春站全场",
          sourceUrl: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
          setlistMatch: null,
        },
      ],
      currentIndex: 0,
    });
    expect(getPlayerAudio().getAttribute("src")).toBeNull();
    usePlayerStore.getState().toggle();
    await vi.waitFor(() => expect(getPlayerAudio().src).toContain("cid=222"));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });
});

describe("playerStore 离线缓存", () => {
  it("falls back to the cached queue when resolve fails (offline cold start)", async () => {
    vi.mocked(biliApi.resolve).mockRejectedValueOnce(new Error("resolve -> offline"));
    const first = {
      key: audioCacheKey("BV1Md4y1T7VW", "111"),
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      title: "云烟成雨",
      eventId: event.id,
      bytes: 10,
      cachedAt: 1,
    };
    await db.audioCache.bulkPut([
      first,
      {
        key: audioCacheKey("BV1Md4y1T7VW", "222"),
        bvid: "BV1Md4y1T7VW",
        cid: "222",
        title: "秋酿",
        eventId: event.id,
        bytes: 10,
        cachedAt: 2,
      },
    ]);
    // 回退队列首选第一行；loadCurrent 走缓存命中路径，src 指向 offline.local 键
    vi.mocked(getCachedMeta).mockResolvedValueOnce(first);
    await usePlayerStore.getState().playEvent(event);
    const state = usePlayerStore.getState();
    expect(state.error).toBeNull();
    expect(state.queue).toHaveLength(2);
    expect(state.queue.map((t) => t.title)).toEqual(["云烟成雨", "秋酿"]);
    expect(state.currentIndex).toBe(0);
    expect(state.queue[0]?.trackKey).toBe("BV1Md4y1T7VW:111");
    await vi.waitFor(() =>
      expect(getPlayerAudio().src).toContain("https://offline.local/audio/BV1Md4y1T7VW/111"),
    );
  });

  it("keeps the resolve error when nothing is cached for the event", async () => {
    vi.mocked(biliApi.resolve).mockRejectedValueOnce(new Error("resolve -> offline"));
    await usePlayerStore.getState().playEvent(event);
    const state = usePlayerStore.getState();
    expect(state.queue).toHaveLength(0);
    expect(state.error).toContain("解析失败");
  });

  it("plays from the offline cache key when the track is cached", async () => {
    vi.mocked(getCachedMeta).mockResolvedValueOnce({
      key: "https://offline.local/audio/BV1Md4y1T7VW/222",
      bvid: "BV1Md4y1T7VW",
      cid: "222",
      title: "秋酿",
      eventId: event.id,
      bytes: 1,
      cachedAt: 1,
    });
    await usePlayerStore.getState().playEvent(event, 0);
    await vi.waitFor(() =>
      expect(getPlayerAudio().src).toContain("https://offline.local/audio/BV1Md4y1T7VW/222"),
    );
  });

  it.each([
    { connection: { type: "wifi" }, enabled: true, resume: false, caches: true },
    { connection: { type: "wifi" }, enabled: true, resume: true, caches: false },
    { connection: { type: "wifi" }, enabled: false, resume: false, caches: false },
    { connection: { type: "wifi", saveData: true }, enabled: true, resume: false, caches: false },
    { connection: { type: "cellular" }, enabled: true, resume: false, caches: false },
    { connection: undefined, enabled: true, resume: false, caches: false },
  ])("applies the paused Wi-Fi auto-cache policy (%o)", async ({ connection, enabled, resume, caches }) => {
    const original = PLAYER_TIMINGS.autoCacheMs;
    PLAYER_TIMINGS.autoCacheMs = 20;
    Object.defineProperty(navigator, "connection", { configurable: true, value: connection });
    const audio = getPlayerAudio();
    let paused = false;
    Object.defineProperty(audio, "paused", { configurable: true, get: () => paused });
    try {
      await db.settings.put({ ...DEFAULT_SETTINGS, autoCacheOnWifi: enabled });
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() => expect(audio.src).toContain("cid=222"));
      vi.mocked(audio.pause).mockImplementation(() => { paused = true; });
      audio.dispatchEvent(new Event("play"));
      usePlayerStore.getState().toggle();
      if (resume) usePlayerStore.getState().toggle();
      if (caches) {
        await vi.waitFor(() =>
          expect(cacheTrack).toHaveBeenCalledWith(
            expect.objectContaining({ bvid: "BV1Md4y1T7VW", cid: "222", eventId: event.id }),
            expect.objectContaining({ signal: expect.anything() }),
          ),
        );
      } else {
        await new Promise((resolve) => setTimeout(resolve, 65));
        expect(cacheTrack).not.toHaveBeenCalled();
      }
    } finally {
      PLAYER_TIMINGS.autoCacheMs = original;
      Reflect.deleteProperty(audio, "paused");
      Reflect.deleteProperty(navigator, "connection");
    }
  });
});

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

function withUserAgent(ua: string): () => void {
  Object.defineProperty(navigator, "userAgent", { configurable: true, value: ua });
  return () => {
    Reflect.deleteProperty(navigator, "userAgent");
  };
}

function cachedMeta(cid: string): {
  key: string;
  bvid: string;
  cid: string;
  title: string;
  eventId: string;
  bytes: number;
  cachedAt: number;
} {
  return {
    key: audioCacheKey("BV1Md4y1T7VW", cid),
    bvid: "BV1Md4y1T7VW",
    cid,
    title: "秋酿",
    eventId: event.id,
    bytes: 100,
    cachedAt: 1,
  };
}

describe("WebKit 在线播放", () => {
  it("uses native HLS on Safari and switches to direct playback when the playlist fails", async () => {
    const restore = withUserAgent(IPHONE_UA);
    const audio = getPlayerAudio();
    vi.spyOn(audio, "canPlayType").mockImplementation((mime) =>
      mime === "application/vnd.apple.mpegurl" ? "maybe" : "",
    );
    try {
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() => expect(audio.src).toContain("q=high&hls=1"));
      audio.dispatchEvent(new Event("error"));
      await vi.waitFor(() => expect(audio.src).toMatch(/cid=222&q=high$/));
      expect(cacheTrack).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("keeps direct streaming in desktop Chrome even if HLS is reported as playable", async () => {
    const restore = withUserAgent("Mozilla/5.0 AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36");
    const audio = getPlayerAudio();
    vi.spyOn(audio, "canPlayType").mockReturnValue("maybe");
    try {
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() => expect(audio.src).toMatch(/cid=222&q=high$/));
      expect(audio.src).not.toContain("hls=1");
    } finally {
      restore();
    }
  });

  it("starts the online stream immediately on WebKit without downloading the whole track first", async () => {
    const restore = withUserAgent(IPHONE_UA);
    try {
      vi.mocked(getCachedMeta).mockResolvedValue(undefined);
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() =>
        expect(getPlayerAudio().src).toContain("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=222"),
      );
      expect(vi.mocked(cacheTrack)).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("does not start a competing whole-track prefetch when the online stream is loading", async () => {
    const restore = withUserAgent(IPHONE_UA);
    try {
      vi.mocked(getCachedMeta).mockResolvedValue(undefined);
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() => expect(getPlayerAudio().src).toContain("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=222"));
      expect(cacheTrack).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("shows loading feedback again when playback stalls after initial readiness", async () => {
    await usePlayerStore.getState().playEvent(event, 0);
    const audio = getPlayerAudio();
    await vi.waitFor(() => expect(audio.src).toContain("cid=222"));
    audio.dispatchEvent(new Event("canplay"));
    expect(usePlayerStore.getState().loading).toBe(false);
    audio.dispatchEvent(new Event("waiting"));
    expect(usePlayerStore.getState().loading).toBe(true);
    audio.dispatchEvent(new Event("playing"));
    expect(usePlayerStore.getState().loading).toBe(false);
  });

  it("retries through the online stream when a cached entry is missing at play time", async () => {
    const restore = withUserAgent(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    );
    try {
      // 元数据在、Cache Storage 条目被系统回收：offline.local 播放报错后应改走在线流
      vi.mocked(getCachedMeta).mockResolvedValue(cachedMeta("222"));
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() =>
        expect(getPlayerAudio().src).toContain("https://offline.local/audio/BV1Md4y1T7VW/222"),
      );
      getPlayerAudio().dispatchEvent(new Event("error"));
      await vi.waitFor(() => expect(getPlayerAudio().src).toContain("/api/bili/stream?bvid=BV1Md4y1T7VW&cid=222"));
      // 预取不应因回退而触发（缓存元数据仍存在）
      expect(vi.mocked(cacheTrack)).not.toHaveBeenCalled();
    } finally {
      vi.mocked(getCachedMeta).mockResolvedValue(undefined);
      restore();
    }
  });
});

describe("currentTime 卡死自愈", () => {
  const timings = { ...PLAYER_TIMINGS };
  afterEach(() => {
    Object.assign(PLAYER_TIMINGS, timings);
    Reflect.deleteProperty(getPlayerAudio(), "paused");
    Reflect.deleteProperty(navigator, "connection");
    vi.unstubAllGlobals();
    vi.mocked(getCachedMeta).mockResolvedValue(undefined);
  });

  async function startPlaying(): Promise<HTMLAudioElement> {
    PLAYER_TIMINGS.stallMs = 60;
    PLAYER_TIMINGS.stallCheckMs = 10;
    const audio = getPlayerAudio();
    let paused = true;
    Object.defineProperty(audio, "paused", { configurable: true, get: () => paused });
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(async () => {
      paused = false;
    });
    vi.mocked(HTMLMediaElement.prototype.pause).mockImplementation(() => {
      paused = true;
    });
    await usePlayerStore.getState().playEvent(event, 0);
    await vi.waitFor(() => expect(audio.src).toContain("cid=222"));
    audio.dispatchEvent(new Event("canplay"));
    audio.dispatchEvent(new Event("playing"));
    return audio;
  }

  it("reconnects when currentTime stops advancing after canplay", async () => {
    const audio = await startPlaying();
    try {
      const playCalls = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
      // currentTime 停在 0 不动（缓冲在涨也照样判）：约 stallMs 后清 src 重连
      await vi.waitFor(
        () => expect(vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length).toBeGreaterThan(playCalls),
        { timeout: 2_000 },
      );
      await vi.waitFor(() => expect(audio.src).toContain("cid=222"));
      expect(usePlayerStore.getState().error).toBeNull();
    } finally {
      Reflect.deleteProperty(audio, "paused");
    }
  });

  it("does not trigger while currentTime keeps advancing", async () => {
    const audio = await startPlaying();
    try {
      const playCalls = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
      const timer = setInterval(() => {
        audio.currentTime += 0.5;
      }, 15);
      await new Promise((resolve) => setTimeout(resolve, 200));
      clearInterval(timer);
      expect(vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length).toBe(playCalls);
      expect(usePlayerStore.getState().error).toBeNull();
      audio.currentTime = 0;
    } finally {
      Reflect.deleteProperty(audio, "paused");
    }
  });

  it("does not trigger while paused", async () => {
    const audio = await startPlaying();
    try {
      usePlayerStore.getState().toggle();
      const playCalls = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length).toBe(playCalls);
      expect(usePlayerStore.getState().error).toBeNull();
    } finally {
      Reflect.deleteProperty(audio, "paused");
    }
  });

  it("does not restart after a system pause with no buffered data", async () => {
    const audio = await startPlaying();
    audio.pause();
    audio.dispatchEvent(new Event("pause"));
    audio.dispatchEvent(new Event("waiting"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().loading).toBe(false);
  });

  it("does not reset the stall deadline on repeated readiness events without progress", async () => {
    const audio = await startPlaying();
    const timer = setInterval(() => {
      for (const name of ["waiting", "canplay", "playing"]) audio.dispatchEvent(new Event(name));
    }, 15);
    try {
      await vi.waitFor(() => expect(vi.mocked(audio.play).mock.calls.length).toBeGreaterThan(1), { timeout: 400 });
    } finally {
      clearInterval(timer);
    }
  });

  it("limits initial buffering even while data trickles in and waiting repeats", async () => {
    Object.assign(PLAYER_TIMINGS, { watchdogMs: 60, startupMaxMs: 160, stallCheckMs: 10 });
    const audio = getPlayerAudio();
    let end = 0;
    Object.defineProperty(audio, "buffered", { configurable: true, get: () => ({ length: 1, end: () => end }) });
    const timer = setInterval(() => {
      end += 0.1;
      audio.dispatchEvent(new Event("waiting"));
    }, 10);
    try {
      await usePlayerStore.getState().playEvent(event, 0);
      await vi.waitFor(() => expect(usePlayerStore.getState().error).toContain("B站"), { timeout: 450 });
    } finally {
      clearInterval(timer);
      Reflect.deleteProperty(audio, "buffered");
    }
  });

  async function secondStall() {
    const audio = await startPlaying();
    await vi.waitFor(() => expect(audio.play).toHaveBeenCalledTimes(2));
    audio.currentTime = 35;
    audio.dispatchEvent(new Event("canplay"));
    audio.dispatchEvent(new Event("playing"));
    return audio;
  }

  it.each([
    [undefined, true],
    [{ type: "cellular" }, true],
    [{ type: "wifi", saveData: true }, true],
    [{ type: "wifi" }, false],
  ] as const)("avoids whole-track recovery on %o with auto cache %s", async (connection, enabled) => {
    Object.defineProperty(navigator, "connection", { configurable: true, value: connection });
    await db.settings.put({ ...DEFAULT_SETTINGS, autoCacheOnWifi: enabled });
    const audio = await secondStall();
    await vi.waitFor(() => expect(audio.play).toHaveBeenCalledTimes(3));
    expect(cacheTrack).not.toHaveBeenCalled();
    audio.dispatchEvent(new Event("playing"));
    await vi.waitFor(() => expect(usePlayerStore.getState().error).toContain("B站"));
  });

  it("ignores the previous source's queued pause while preparing the next track", async () => {
    const audio = await startPlaying();
    usePlayerStore.getState().next();
    audio.dispatchEvent(new Event("pause"));
    await vi.waitFor(() => expect(audio.src).toContain("cid=111"));
  });

  it.each(["pause", "next", "cellular", "timeout"])("cancels recovery without stale playback on %s", async (action) => {
    if (action === "timeout") PLAYER_TIMINGS.recoveryCacheMs = 80;
    const connection = Object.assign(new EventTarget(), { type: "wifi" });
    Object.defineProperty(navigator, "connection", { configurable: true, value: connection });
    vi.mocked(cacheTrack).mockImplementationOnce((_track, options) =>
      new Promise((_, reject) => options?.signal?.addEventListener("abort", () => reject(options.signal?.reason))),
    );
    const audio = await secondStall();
    await vi.waitFor(() => expect(cacheTrack).toHaveBeenCalledTimes(1));
    if (action === "next") usePlayerStore.getState().next();
    else if (action === "pause") usePlayerStore.getState().toggle();
    else if (action === "timeout") {
      await vi.waitFor(() => expect(audio.play).toHaveBeenCalledTimes(3));
      expect(usePlayerStore.getState().recoveryPercent).toBeNull();
    } else {
      connection.type = "cellular";
      connection.dispatchEvent(new Event("change"));
    }
    expect(vi.mocked(cacheTrack).mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    if (action === "pause") {
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(audio.play).toHaveBeenCalledTimes(2);
      expect(usePlayerStore.getState().loading).toBe(false);
      expect(usePlayerStore.getState().position).toBe(35);
    } else {
      await vi.waitFor(() => expect(audio.play).toHaveBeenCalledTimes(3));
      expect(audio.src).toContain(action === "next" ? "cid=111" : "cid=222");
    }
  });

  it("releases streaming priority, writes real chunks and resumes from offline storage on Wi-Fi", async () => {
    const actual = await vi.importActual<typeof import("../lib/audioCache")>("../lib/audioCache");
    vi.mocked(cacheTrack).mockImplementationOnce(actual.cacheTrack);
    vi.mocked(getCachedMeta).mockImplementation(actual.getCachedMeta);
    Object.defineProperty(navigator, "connection", { configurable: true, value: { type: "wifi" } });
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(new Uint8Array([1, 2, 3]), {
      status: 206, headers: { "content-range": "bytes 0-2/3", "content-type": "audio/mp4" },
    }));
    vi.stubGlobal("fetch", fetchImpl);
    const audio = await secondStall();
    await vi.waitFor(() => expect(audio.play).toHaveBeenCalledTimes(3));
    const key = audioCacheKey("BV1Md4y1T7VW", "222");
    expect(audio.src).toBe(key);
    expect(fetchImpl.mock.calls.some(([url]) => String(url).includes("chunk=1"))).toBe(true);
    expect((await (await caches.match(key))?.arrayBuffer())?.byteLength).toBe(3);
    audio.currentTime = 0;
    audio.dispatchEvent(new Event("loadedmetadata"));
    expect(audio.currentTime).toBe(35);
  });
});
