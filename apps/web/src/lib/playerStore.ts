import { trackKeyOf, type EventRecord, type Track } from "@nexttimeplayer/shared";
import { create } from "zustand";
import { isWebKitLike } from "../sw/stream";
import { timeoutSignal } from "./abort";
import { audioCacheKey, cacheTrack, getCachedMeta, listCached } from "./audioCache";
import { biliApi, isBilibiliUrl } from "./bili";
import { coverDataUrl } from "./cover";
import { getSettings, type AudioCacheMeta, type SettingRow } from "./db";
import { buildQueue, type BiliSource } from "./matching";
import { getNetworkInformation, isWifiLike } from "./network";

const QUEUE_STORAGE_KEY = "ntp.playerQueue.v1";

export interface PlayerState {
  eventId: string | null;
  eventTitle: string;
  queue: Track[];
  currentIndex: number;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  buffered: number;
  error: string | null;
  lastEventBiliUrl: string | null;
  playEvent: (event: EventRecord, sourceIndex?: number) => Promise<void>;
  playFrom: (event: EventRecord, tracks: Track[], index: number) => void;
  playTrackAt: (index: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  stop: () => void;
  retry: () => void;
  retryLastEvent: () => void;
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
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
  lastEventBiliUrl: null,

  async playEvent(event, sourceIndex) {
    // 入口即递增代际：无论两个请求的 resolve 以何种顺序结算，写回状态的都只有最后发起的那次
    const token = ++loadToken;
    lastEventRequest = event;
    audio.pause();
    clearAutoCache();
    const biliUrl = event.data.links.find((link) => isBilibiliUrl(link.url))?.url ?? null;
    // 新播放意图入口即替换队列并清掉旧快照：解析失败时错误态仍能以本场演出为上下文
    set({
      loading: true,
      error: null,
      eventId: event.id,
      eventTitle: event.data.title,
      queue: [],
      currentIndex: -1,
      playing: false,
      position: 0,
      duration: 0,
      buffered: 0,
      lastEventBiliUrl: biliUrl,
    });
    clearSnapshot();
    const biliLinks = event.data.links.filter((link) => isBilibiliUrl(link.url));
    const links = sourceIndex === undefined ? biliLinks : biliLinks.slice(sourceIndex, sourceIndex + 1);
    if (links.length === 0) {
      set({ loading: false, error: "该演出没有 B站 视频链接" });
      return;
    }
    const settled = await Promise.allSettled(links.map((link) => biliApi.resolve(link.url)));
    const sources: BiliSource[] = [];
    settled.forEach((result, index) => {
      if (result.status === "fulfilled") {
        sources.push({ label: links[index]?.label ?? "", url: links[index]?.url ?? "", resolve: result.value });
      }
    });
    // resolve 期间若有更新的 playEvent 或 stop()/loadCurrent 递增过代际，本次结果已过期
    if (token !== loadToken) return;
    if (sources.length === 0) {
      // resolve 依赖在线接口且服务端 no-store、SW 也不缓存 /api，离线冷启动必失败；
      // 此时回退到本地已缓存曲目（行序按 cachedAt，整场缓存时即队列顺序），保住飞行模式下整场播放
      const cachedRows = await listCached(event.id).catch(() => []);
      // 缓存读取同样是 await，期间可能有新的 playEvent/stop 推进代际
      if (token !== loadToken) return;
      if (cachedRows.length > 0) {
        const queue: Track[] = cachedRows.map((row, index) => ({
          trackKey: trackKeyOf(row.bvid, row.cid),
          bvid: row.bvid,
          cid: row.cid,
          page: index + 1,
          title: row.title,
          durationSeconds: 0,
          eventId: event.id,
          sourceIndex: 0,
          sourceLabel: "离线缓存",
          sourceUrl: biliUrl ?? "",
          setlistMatch: null,
        }));
        set({ queue, currentIndex: 0, error: null });
        persistSnapshot();
        void loadCurrent();
        return;
      }
      set({ loading: false, error: "视频信息解析失败，请稍后重试" });
      return;
    }
    const queue = buildQueue(event.id, sources, event.data.setlist);
    if (queue.length === 0) {
      set({ loading: false, error: "没有可播放的曲目" });
      return;
    }
    set({ eventId: event.id, eventTitle: event.data.title, queue, currentIndex: 0, error: null });
    persistSnapshot();
    void loadCurrent();
  },

  // 已有曲目列表（如缓存行）直接按曲目开播：跳过 resolve，离线也可用，队列保留整场顺序
  playFrom(event, tracks, index) {
    const safeIndex = Math.min(Math.max(index, 0), tracks.length - 1);
    const target = tracks[safeIndex];
    if (target === undefined) return;
    clearAutoCache();
    lastEventRequest = event;
    set({
      eventId: event.id,
      eventTitle: event.data.title,
      queue: tracks,
      currentIndex: safeIndex,
      playing: false,
      position: 0,
      duration: target.durationSeconds,
      buffered: 0,
      error: null,
      lastEventBiliUrl: event.data.links.find((link) => isBilibiliUrl(link.url))?.url ?? null,
    });
    persistSnapshot();
    void loadCurrent();
  },

  playTrackAt(index) {
    const { queue } = get();
    if (index < 0 || index >= queue.length) return;
    set({ currentIndex: index, error: null });
    persistSnapshot();
    void loadCurrent();
  },

  toggle() {
    const { currentIndex, queue } = get();
    if (currentIndex < 0 || queue[currentIndex] === undefined) return;
    if (audio.getAttribute("src") === null) {
      // 会话恢复后 audio 还没有播放源，先装载当前曲目而不是对空 src 调 play()
      void loadCurrent();
      return;
    }
    if (audio.paused) void audio.play().catch(() => undefined);
    else audio.pause();
  },

  next() {
    const { currentIndex, queue } = get();
    if (currentIndex >= 0 && currentIndex + 1 < queue.length) {
      set({ currentIndex: currentIndex + 1, error: null });
      persistSnapshot();
      void loadCurrent();
      return;
    }
    if (currentIndex >= 0) {
      audio.pause();
      set({ playing: false });
    }
  },

  prev() {
    const { currentIndex } = get();
    if (currentIndex <= 0) {
      audio.currentTime = 0;
      return;
    }
    set({ currentIndex: currentIndex - 1, error: null });
    persistSnapshot();
    void loadCurrent();
  },

  seek(seconds) {
    const { duration } = get();
    const limit = Number.isFinite(duration) && duration > 0 ? duration : audio.duration;
    if (!Number.isFinite(limit) || limit <= 0) {
      audio.currentTime = Math.max(0, seconds);
      return;
    }
    audio.currentTime = Math.min(Math.max(0, seconds), limit);
  },

  retry() {
    if (get().currentIndex < 0) return;
    retried = false;
    streamFallback = false;
    prefillFallback = false;
    set({ error: null });
    void loadCurrent();
  },

  retryLastEvent() {
    const last = lastEventRequest;
    if (last === null) return;
    retried = false;
    lastTrackKey = null;
    void get().playEvent(last);
  },

  stop() {
    clearWatchdog();
    clearAutoCache();
    lastTrackKey = null;
    lastEventRequest = null;
    retried = false;
    streamFallback = false;
    prefillFallback = false;
    recoveryToken = null;
    loadToken += 1;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    set({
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
      lastEventBiliUrl: null,
    });
    clearSnapshot();
  },
}));

const audio = new Audio();
audio.preload = "auto";

export function getPlayerAudio(): HTMLAudioElement {
  return audio;
}

const FALLBACK_HINT = "部分网络或地区可能无法访问，去 B站 看原视频";

// 导出仅供测试缩短 15s 时序
export const PLAYER_TIMINGS = { watchdogMs: 15_000, autoCacheMs: 10_000, prefetchMs: 120_000 };

let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
let loadToken = 0;
let retried = false;
let lastTrackKey: string | null = null;
let lastEventRequest: EventRecord | null = null;
let autoCacheTimer: ReturnType<typeof setTimeout> | null = null;
// 缓存条目被系统回收时换在线地址重试，仅对当前曲目生效
let streamFallback = false;
// 当前曲目已进入「整段下载兜底」，避免并发重复启动
let prefillFallback = false;
let recoveryToken: number | null = null;

const OFFLINE_ORIGIN = "https://offline.local/";

function clearWatchdog(): void {
  if (watchdogTimer !== null) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

function clearAutoCache(): void {
  if (autoCacheTimer !== null) {
    clearTimeout(autoCacheTimer);
    autoCacheTimer = null;
  }
}

function scheduleAutoCache(track: Track, settings: SettingRow | null): void {
  clearAutoCache();
  if (settings === null || !settings.autoCacheOnWifi) return;
  if (!isWifiLike(getNetworkInformation())) return;
  autoCacheTimer = setTimeout(() => {
    autoCacheTimer = null;
    void cacheTrack({ bvid: track.bvid, cid: track.cid, title: track.title, eventId: track.eventId }).catch(
      () => undefined,
    );
  }, PLAYER_TIMINGS.autoCacheMs);
}

function failPlayback(): void {
  clearWatchdog();
  clearAutoCache();
  usePlayerStore.setState({ loading: false, playing: false, error: `播放失败：${FALLBACK_HINT}` });
}

function bufferedEndOf(element: HTMLAudioElement): number {
  const ranges: TimeRanges | undefined = element.buffered;
  if (ranges === undefined || ranges.length === 0) return 0;
  return ranges.end(ranges.length - 1);
}

function armWatchdog(token: number): void {
  clearWatchdog();
  let lastBufferedEnd = 0;
  let stalledTicks = 0;
  const tick = (): void => {
    watchdogTimer = null;
    if (token !== loadToken) return;
    // 数据已就绪（canplay 早于武装时清理落空，或清理与时序竞争）不得重启健康播放
    if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
    // Safari 逐段拉流每段都有 TTFB：只要缓冲还在增长就说明流仍在推进，重新计时而不是判死
    const bufferedEnd = bufferedEndOf(audio);
    const src = audio.currentSrc || audio.src;
    const streamSrc = src !== "" && !src.startsWith(OFFLINE_ORIGIN);
    if (bufferedEnd > lastBufferedEnd) {
      lastBufferedEnd = bufferedEnd;
      stalledTicks = 0;
      watchdogTimer = setTimeout(tick, PLAYER_TIMINGS.watchdogMs);
      return;
    }
    stalledTicks += 1;
    // 在线流一个字节都不到：并发启动整段下载兜底，不再只等这条可能已黑洞的转发连接
    if (streamSrc && bufferedEnd === 0 && stalledTicks === 1) {
      void startPrefillRecovery(token);
    }
    if (stalledTicks === 1 && !retried && bufferedEnd > 0) {
      retried = true;
      audio.load();
      void audio.play().catch(() => undefined);
      lastBufferedEnd = 0;
      stalledTicks = 0;
      watchdogTimer = setTimeout(tick, PLAYER_TIMINGS.watchdogMs);
      return;
    }
    // 中段停滞且已重试过一次：同样转整段下载兜底
    if (stalledTicks >= 2 && streamSrc && !prefillFallback) {
      void startPrefillRecovery(token);
    }
    // 兜底下载在途时不判死，由它的最终结果决定切缓存还是报错
    if (stalledTicks >= 2 && recoveryToken !== token) {
      failPlayback();
      return;
    }
    watchdogTimer = setTimeout(tick, PLAYER_TIMINGS.watchdogMs);
  };
  watchdogTimer = setTimeout(tick, PLAYER_TIMINGS.watchdogMs);
}

function seekBy(offset: number): void {
  usePlayerStore.getState().seek(audio.currentTime + offset);
}

function updateMediaSession(track: Track, eventTitle: string): void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  const session = navigator.mediaSession;
  if (!session) return;
  if (typeof MediaMetadata === "function") {
    try {
      const artwork = coverDataUrl(track.eventId);
      session.metadata = new MediaMetadata({
        title: track.title,
        artist: "房东的猫",
        album: eventTitle,
        artwork: artwork === "" ? [] : [{ src: artwork, sizes: "512x512", type: "image/png" }],
      });
    } catch {
      // 部分实现拒绝 dataURL artwork，不影响播放
    }
  }
  const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    ["play", () => { void audio.play().catch(() => undefined); }],
    ["pause", () => audio.pause()],
    ["previoustrack", () => usePlayerStore.getState().prev()],
    ["nexttrack", () => usePlayerStore.getState().next()],
    ["seekto", (details) => { if (typeof details.seekTime === "number") usePlayerStore.getState().seek(details.seekTime); }],
    ["seekforward", (details) => seekBy(details.seekOffset ?? 10)],
    ["seekbackward", (details) => seekBy(-(details.seekOffset ?? 10))],
  ];
  for (const [action, handler] of handlers) {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // 不支持的动作忽略
    }
  }
}

function isWebKitMedia(): boolean {
  return typeof navigator !== "undefined" && isWebKitLike(navigator.userAgent);
}

// WebKit 媒体加载器要么逐段拉流、要么抱住一个慢响应，中途无法把 200 变成可播；
// 页面侧先整段写入缓存再设 src，能看到真实下载进度，也不依赖 SW 长时间占住媒体请求，
// 移动网络下比「SW 等 15s 再回退透传」可靠
async function prefillTrack(track: Track): Promise<AudioCacheMeta | undefined> {
  try {
    await cacheTrack(
      { bvid: track.bvid, cid: track.cid, title: track.title, eventId: track.eventId },
      { signal: timeoutSignal(PLAYER_TIMINGS.prefetchMs) },
    );
    return await getCachedMeta(track.bvid, track.cid).catch(() => undefined);
  } catch {
    // 预取失败照旧回退在线拉流，交给看门狗与 SW 兜底
    return undefined;
  }
}

// 在线流转发链路卡死时的兜底：并行整段下载（不打断当前流，先出声者胜），
// 下载完成且流仍未就绪时切到缓存播放；Chrome 走转发流的唯一成功路径就此与 Safari 对齐
async function startPrefillRecovery(token: number): Promise<void> {
  if (prefillFallback) return;
  const state = usePlayerStore.getState();
  const track = state.queue[state.currentIndex];
  if (track === undefined) return;
  prefillFallback = true;
  recoveryToken = token;
  const meta = await prefillTrack(track);
  if (recoveryToken === token) recoveryToken = null;
  if (token !== loadToken) return;
  if (meta === undefined) {
    failPlayback();
    return;
  }
  // 流已自行恢复出声则让它继续，缓存留给重播
  if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
  retried = false;
  streamFallback = false;
  void loadCurrent();
}

async function loadCurrent(): Promise<void> {
  const state = usePlayerStore.getState();
  const track = state.queue[state.currentIndex];
  if (track === undefined) return;
  if (track.trackKey !== lastTrackKey) {
    lastTrackKey = track.trackKey;
    retried = false;
    streamFallback = false;
    prefillFallback = false;
  }
  const token = ++loadToken;
  // 预取期间可能持续数十秒，旧曲目不应继续出声
  audio.pause();
  usePlayerStore.setState({ loading: true, error: null, position: 0, buffered: 0, duration: track.durationSeconds });
  updateMediaSession(track, state.eventTitle);
  const settings = await getSettings().catch(() => null);
  if (token !== loadToken) return;
  let cached = await getCachedMeta(track.bvid, track.cid).catch(() => undefined);
  if (token !== loadToken) return;
  if (cached === undefined && isWebKitMedia()) {
    cached = await prefillTrack(track);
    if (token !== loadToken) return;
  }
  const quality = settings?.audioQuality ?? "high";
  const useCache = cached !== undefined && !streamFallback;
  audio.src = useCache
    ? audioCacheKey(track.bvid, track.cid)
    : biliApi.streamUrl(track.bvid, track.cid, quality);
  audio.load();
  // 看门狗必须在 await play() 之前武装：流卡住时 play() 的 promise 可能永不结算，
  // 若在其后武装则看门狗永不触发，用户将一直停留在 loading
  armWatchdog(token);
  if (!useCache) scheduleAutoCache(track, settings);
  try {
    await audio.play();
  } catch (err) {
    // 手势策略拒绝自动播放：流本身可能健康，保持暂停等待用户手势；看门狗重试只对卡流有意义
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      clearWatchdog();
      usePlayerStore.setState({ loading: false });
    }
  }
}

audio.addEventListener("canplay", () => {
  clearWatchdog();
  usePlayerStore.setState({ loading: false });
});
audio.addEventListener("loadedmetadata", () => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    usePlayerStore.setState({ duration: audio.duration });
  }
});
audio.addEventListener("timeupdate", () => {
  usePlayerStore.setState({ position: audio.currentTime });
});
audio.addEventListener("progress", () => {
  const { buffered } = audio;
  if (buffered.length === 0) return;
  usePlayerStore.setState({ buffered: buffered.end(buffered.length - 1) });
});
audio.addEventListener("play", () => {
  usePlayerStore.setState({ playing: true, error: null });
});
audio.addEventListener("pause", () => {
  usePlayerStore.setState({ playing: false });
});
audio.addEventListener("error", () => {
  if (usePlayerStore.getState().currentIndex < 0) return;
  // 兜底下载在途：媒体元素此刻的报错不作为判据，等下载结果决定
  if (recoveryToken !== null && recoveryToken === loadToken) return;
  const src = audio.currentSrc || audio.src;
  if (!retried && src.startsWith(OFFLINE_ORIGIN)) {
    // 元数据还在但缓存条目可能已被系统回收（Safari 按存储压力清 Cache Storage）：换在线地址重试
    retried = true;
    streamFallback = true;
    void loadCurrent();
    return;
  }
  if (!retried) {
    retried = true;
    void loadCurrent();
    return;
  }
  // 在线流重试后仍报错：再赌一次不如整段下载兜底
  if (!src.startsWith(OFFLINE_ORIGIN) && !prefillFallback) {
    void startPrefillRecovery(loadToken);
    return;
  }
  failPlayback();
});
audio.addEventListener("ended", () => {
  usePlayerStore.getState().next();
});

function persistSnapshot(): void {
  const { eventId, eventTitle, queue, currentIndex } = usePlayerStore.getState();
  if (eventId === null || queue.length === 0) return;
  try {
    sessionStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify({ eventId, eventTitle, queue, currentIndex }));
  } catch {
    // 存储被禁用或已满时放弃持久化（恢复属增强项，不影响播放）
  }
}

function clearSnapshot(): void {
  try {
    sessionStorage.removeItem(QUEUE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function restoreQueueFromSession(): void {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(QUEUE_STORAGE_KEY);
  } catch {
    return;
  }
  if (raw === null) return;
  try {
    const snapshot = JSON.parse(raw) as {
      eventId?: string;
      eventTitle?: string;
      queue?: Track[];
      currentIndex?: number;
    };
    if (!Array.isArray(snapshot.queue) || snapshot.queue.length === 0) return;
    const currentIndex = Math.min(Math.max(snapshot.currentIndex ?? 0, 0), snapshot.queue.length - 1);
    usePlayerStore.setState({
      eventId: snapshot.eventId ?? null,
      eventTitle: snapshot.eventTitle ?? "",
      queue: snapshot.queue,
      currentIndex,
      position: 0,
      duration: snapshot.queue[currentIndex]?.durationSeconds ?? 0,
    });
  } catch {
    clearSnapshot();
  }
}
