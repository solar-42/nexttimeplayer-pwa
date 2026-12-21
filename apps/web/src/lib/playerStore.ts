import { trackKeyOf, type EventRecord, type Track } from "@nexttimeplayer/shared";
import { create } from "zustand";
import { audioCacheKey, cacheTrack, getCachedMeta, listCached, setStreamingTrack } from "./audioCache";
import { biliApi, isBilibiliUrl } from "./bili";
import { coverDataUrl } from "./cover";
import { getSettings } from "./db";
import { buildQueue, type BiliSource } from "./matching";
import { getNetworkInformation } from "./network";
import { prewarmTrack, supportsNativeHls } from "./prewarm";

const QUEUE_STORAGE_KEY = "ntp.playerQueue.v1";

export interface PlayerState {
  eventId: string | null;
  eventTitle: string;
  queue: Track[];
  currentIndex: number;
  playing: boolean;
  loading: boolean;
  recoveryPercent: number | null;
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
  recoveryPercent: null,
  position: 0,
  duration: 0,
  buffered: 0,
  error: null,
  lastEventBiliUrl: null,

  async playEvent(event, sourceIndex) {
    // 入口即递增代际：无论两个请求的 resolve 以何种顺序结算，写回状态的都只有最后发起的那次
    const token = ++loadToken;
    lastEventRequest = event;
    stopCurrentStream();
    audio.pause();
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
    if (stallCacheController !== null) {
      pausePlayback();
      return;
    }
    if (audio.getAttribute("src") === null) {
      // 会话恢复后 audio 还没有播放源，先装载当前曲目而不是对空 src 调 play()
      void loadCurrent(get().position);
      return;
    }
    if (audio.paused) resumePlayback();
    else pausePlayback();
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
      stopCurrentStream();
      audio.pause();
      set({ playing: false, loading: false });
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
    if (stallCacheController !== null) {
      set({ position: Math.max(0, Math.min(seconds, get().duration || seconds)) });
      return;
    }
    // seek 恢复期 currentTime 本就不前进，重置卡死计时避免误杀
    notePositionProgress();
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
    stallRecoveries = 0;
    streamFallback = false;
    hlsFallback = false;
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
    lastTrackKey = null;
    lastEventRequest = null;
    retried = false;
    stallRecoveries = 0;
    streamFallback = false;
    hlsFallback = false;
    stopCurrentStream();
    recoveryPosition = null;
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
export const PLAYER_TIMINGS = {
  watchdogMs: 15_000,
  startupMaxMs: 45_000,
  recoveryCacheMs: 45_000,
  autoCacheMs: 10_000,
  // currentTime 卡死检测：播放意图下位置连续 stallMs 不前进判定卡死，
  // 每 stallCheckMs 检查一次（与初始缓冲看门狗共用同一只定时器）
  stallMs: 8_000,
  stallCheckMs: 1_000,
};

let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
let loadToken = 0;
let wantsPlayback = false;
let startupDeadline = 0;
let retried = false;
let lastTrackKey: string | null = null;
let lastEventRequest: EventRecord | null = null;
let autoCacheTimer: ReturnType<typeof setTimeout> | null = null;
let autoCacheController: AbortController | null = null;
let onlineTrack: Track | null = null;
// 缓存条目被系统回收时换在线地址重试，仅对当前曲目生效
let streamFallback = false;
let hlsFallback = false;
let recoveryPosition: number | null = null;
let lastQuality: "high" | "low" = "high";
// 卡死自愈状态：canplaySeen 后才启用 currentTime 检测（首播慢由初始看门狗管），
// stallRecoveries 为当前曲目已用掉的自愈阶梯级数，换曲/手动重试时清零
let canplaySeen = false;
let stallRecoveries = 0;
let lastProgressPosition = 0;
let lastProgressAt = 0;
let stallCacheController: AbortController | null = null;

function notePositionProgress(): void {
  lastProgressPosition = audio.currentTime;
  lastProgressAt = Date.now();
}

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
  autoCacheController?.abort();
  autoCacheController = null;
}

function suspendMonitoring(): void {
  wantsPlayback = false;
  clearWatchdog();
  stallCacheController?.abort();
  stallCacheController = null;
  setStreamingTrack(null);
  usePlayerStore.setState({ recoveryPercent: null });
}

function stopCurrentStream(): void {
  suspendMonitoring();
  clearAutoCache();
  onlineTrack = null;
}

function resumePlayback(): void {
  if (stallCacheController !== null) return;
  if (!audio.getAttribute("src")) {
    void loadCurrent(usePlayerStore.getState().position);
    return;
  }
  wantsPlayback = true;
  startupDeadline = Date.now() + PLAYER_TIMINGS.startupMaxMs;
  const token = loadToken;
  clearAutoCache();
  notePositionProgress();
  armWatchdog(token);
  setStreamingTrack(onlineTrack);
  void audio.play().catch(() => {
    if (token === loadToken && audio.paused) suspendMonitoring();
  });
}

// 自动下载仅允许已确认的 Wi-Fi，网络切换时只撤销自己的缓存订阅。
async function cacheOnWifi(track: Track, controller: AbortController, recovery: boolean): Promise<void> {
  const connection = getNetworkInformation();
  const allowed = () => connection?.type === "wifi" && connection.saveData !== true && navigator.onLine !== false;
  if (!connection || !allowed()) return;
  const settings = await getSettings();
  if (!settings.autoCacheOnWifi || !allowed()) return;
  controller.signal.throwIfAborted();
  const checkNetwork = (): void => { if (!allowed()) controller.abort(); };
  connection.addEventListener?.("change", checkNetwork);
  try {
    await cacheTrack(track, {
      signal: controller.signal,
      onProgress: recovery ? (received, total) => {
        if (total && stallCacheController === controller && !controller.signal.aborted) {
          usePlayerStore.setState({ recoveryPercent: Math.floor(received * 100 / total) });
        }
      } : undefined,
    });
    if (recovery && stallCacheController === controller && !controller.signal.aborted) streamFallback = false;
  } finally {
    connection.removeEventListener?.("change", checkNetwork);
  }
}

function pausePlayback(): void {
  const recovering = stallCacheController !== null;
  suspendMonitoring();
  audio.pause();
  usePlayerStore.setState({ playing: false, loading: false });
  clearAutoCache();
  const track = onlineTrack;
  if (track === null || audio.ended || recovering) return;
  autoCacheTimer = setTimeout(() => {
    autoCacheTimer = null;
    const controller = new AbortController();
    autoCacheController = controller;
    void cacheOnWifi(track, controller, false).catch(() => undefined).finally(() => {
      if (autoCacheController === controller) autoCacheController = null;
    });
  }, PLAYER_TIMINGS.autoCacheMs);
}

function failPlayback(): void {
  stopCurrentStream();
  audio.pause();
  recoveryPosition = null;
  usePlayerStore.setState({ loading: false, playing: false, error: `播放失败：${FALLBACK_HINT}` });
}

function bufferedEndOf(element: HTMLAudioElement): number {
  const ranges: TimeRanges | undefined = element.buffered;
  if (ranges === undefined || ranges.length === 0) return 0;
  return ranges.end(ranges.length - 1);
}

function fallbackFromHls(): boolean {
  if (!audio.src.endsWith("&hls=1")) return false;
  if (!hlsFallback) {
    hlsFallback = true;
    // 旧曲目播放位置不能覆盖尚未应用的恢复位置。
    void loadCurrent(recoveryPosition ?? audio.currentTime, canplaySeen ? undefined : startupDeadline);
  }
  return true;
}

// 卡死自愈阶梯：1) 清 src 重连同一流（重建媒体管线连接）
// 2) 分块整轨缓存后走离线缓存播放（绕开渐进式管线；离线源卡死则反向切在线）
// 3) failPlayback。HLS 源第一级先降级渐进式流。
function recoverFromStall(token: number): void {
  const position = recoveryPosition ?? audio.currentTime;
  const src = audio.currentSrc || audio.src;
  stallRecoveries += 1;
  if (stallRecoveries === 1) {
    if (fallbackFromHls()) return;
    recoveryPosition = position > 0 ? position : null;
    audio.removeAttribute("src");
    audio.load();
    void loadCurrent(position);
    return;
  }
  if (stallRecoveries === 2) {
    if (src.startsWith(OFFLINE_ORIGIN)) {
      streamFallback = true;
      void loadCurrent(position);
      return;
    }
    const state = usePlayerStore.getState();
    const track = state.queue[state.currentIndex];
    if (track === undefined) {
      failPlayback();
      return;
    }
    const connection = getNetworkInformation();
    if (connection?.type !== "wifi" || connection.saveData || navigator.onLine === false) {
      void loadCurrent(position);
      return;
    }
    // 先释放在线流，避免 cacheTrack 被同曲播放优先策略拦截。
    const controller = new AbortController();
    stallCacheController = controller;
    setStreamingTrack(null);
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    usePlayerStore.setState({ loading: true, playing: true, position, recoveryPercent: 0 });
    const timer = setTimeout(() => controller.abort(), PLAYER_TIMINGS.recoveryCacheMs);
    void cacheOnWifi(track, controller, true).catch(() => undefined).finally(() => {
      clearTimeout(timer);
      // 切歌或主动暂停时放弃恢复。超时、断网、缓存失败则再尝试一次在线流。
      if (token !== loadToken || stallCacheController !== controller || !wantsPlayback) return;
      stallCacheController = null;
      void loadCurrent(usePlayerStore.getState().position);
    });
    return;
  }
  failPlayback();
}

// 每次装载只启动一个检查循环。waiting/canplay/playing 抖动不能延长超时。
function armWatchdog(token: number): void {
  clearWatchdog();
  let lastBufferedEnd = bufferedEndOf(audio);
  let lastBufferAt = Date.now();
  const schedule = (): void => {
    watchdogTimer = setTimeout(tick, Math.min(PLAYER_TIMINGS.stallCheckMs, PLAYER_TIMINGS.watchdogMs));
  };
  const tick = (): void => {
    watchdogTimer = null;
    if (token !== loadToken || !wantsPlayback || audio.ended) return;
    const now = Date.now();
    if (!canplaySeen && audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) markReady();
    if (canplaySeen) {
      if (audio.paused) return;
      if (Math.abs(audio.currentTime - lastProgressPosition) > 0.05) notePositionProgress();
      else if (now - lastProgressAt >= PLAYER_TIMINGS.stallMs) {
        recoverFromStall(token);
        return;
      }
    } else {
      // 首播有进展可延长单次等待，但 HLS 降级和直连重试共用总期限。
      if (now >= startupDeadline) {
        failPlayback();
        return;
      }
      const end = bufferedEndOf(audio);
      if (end > lastBufferedEnd) {
        lastBufferedEnd = end;
        lastBufferAt = now;
      } else if (now - lastBufferAt >= PLAYER_TIMINGS.watchdogMs) {
        if (fallbackFromHls()) return;
        if (retried) failPlayback();
        else {
          retried = true;
          if (audio.src.startsWith(OFFLINE_ORIGIN)) streamFallback = true;
          void loadCurrent(recoveryPosition ?? audio.currentTime, startupDeadline);
        }
        return;
      }
    }
    schedule();
  };
  schedule();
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
    ["play", resumePlayback],
    ["pause", pausePlayback],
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

async function loadCurrent(position = 0, deadline?: number): Promise<void> {
  const state = usePlayerStore.getState();
  const track = state.queue[state.currentIndex];
  if (track === undefined) return;
  if (track.trackKey !== lastTrackKey) {
    lastTrackKey = track.trackKey;
    retried = false;
    streamFallback = false;
    hlsFallback = false;
    stallRecoveries = 0;
  }
  canplaySeen = false;
  const token = ++loadToken;
  stopCurrentStream();
  setStreamingTrack(track);
  audio.pause();
  recoveryPosition = position > 0 ? position : null;
  usePlayerStore.setState({ loading: true, playing: false, error: null, position, buffered: 0, duration: track.durationSeconds });
  updateMediaSession(track, state.eventTitle);
  const settings = await getSettings().catch(() => null);
  if (token !== loadToken) return;
  const cached = await getCachedMeta(track.bvid, track.cid).catch(() => undefined);
  if (token !== loadToken) return;
  const quality = settings?.audioQuality ?? "high";
  lastQuality = quality;
  const useCache = cached !== undefined && !streamFallback;
  onlineTrack = useCache ? null : track;
  setStreamingTrack(onlineTrack);
  const streamUrl = biliApi.streamUrl(track.bvid, track.cid, quality);
  audio.src = useCache
    ? audioCacheKey(track.bvid, track.cid)
    : streamUrl + (!hlsFallback && supportsNativeHls(audio) ? "&hls=1" : "");
  audio.load();
  // 看门狗必须在 await play() 之前武装：流卡住时 play() 的 promise 可能永不结算，
  // 若在其后武装则看门狗永不触发，用户将一直停留在 loading
  wantsPlayback = true;
  startupDeadline = deadline ?? Date.now() + PLAYER_TIMINGS.startupMaxMs;
  armWatchdog(token);
  try {
    await audio.play();
  } catch (err) {
    // 手势策略拒绝自动播放：流本身可能健康，保持暂停等待用户手势；看门狗重试只对卡流有意义
    if (token === loadToken && err instanceof DOMException && err.name === "NotAllowedError") {
      suspendMonitoring();
      usePlayerStore.setState({ loading: false });
    }
  }
}

function markReady(): void {
  if (!wantsPlayback || stallCacheController !== null) return;
  if (!canplaySeen) {
    canplaySeen = true;
    notePositionProgress();
  }
  usePlayerStore.setState({ loading: false });
}

audio.addEventListener("canplay", markReady);
audio.addEventListener("loadedmetadata", () => {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    usePlayerStore.setState({ duration: audio.duration });
  }
  if (recoveryPosition !== null) {
    audio.currentTime = recoveryPosition;
    recoveryPosition = null;
  }
});
audio.addEventListener("seeking", () => {
  notePositionProgress();
});
audio.addEventListener("timeupdate", () => {
  if (!stallCacheController && recoveryPosition === null) usePlayerStore.setState({ position: audio.currentTime });
});
audio.addEventListener("progress", () => {
  const { buffered } = audio;
  if (buffered.length === 0) return;
  usePlayerStore.setState({ buffered: buffered.end(buffered.length - 1) });
});
audio.addEventListener("play", () => {
  if (stallCacheController !== null || usePlayerStore.getState().currentIndex < 0) return;
  if (!wantsPlayback) {
    wantsPlayback = true;
    startupDeadline = Date.now() + PLAYER_TIMINGS.startupMaxMs;
    notePositionProgress();
    armWatchdog(loadToken);
  }
  clearAutoCache();
  setStreamingTrack(onlineTrack);
  usePlayerStore.setState({ playing: true, error: null });
});
audio.addEventListener("pause", () => {
  // 忽略更换源时排队的旧 pause，以及为整轨缓存主动释放流产生的 pause。
  if (!audio.paused || audio.ended || audio.error || stallCacheController !== null || !wantsPlayback) return;
  suspendMonitoring();
  usePlayerStore.setState({ playing: false, loading: false });
});
audio.addEventListener("waiting", () => {
  if (wantsPlayback && !stallCacheController) usePlayerStore.setState({ loading: true });
});
audio.addEventListener("playing", () => {
  if (!wantsPlayback || stallCacheController !== null) return;
  markReady();
  // 当前曲目已出声再预热下一首，避免与首播抢带宽
  const { queue, currentIndex } = usePlayerStore.getState();
  const next = queue[currentIndex + 1];
  if (next !== undefined) prewarmTrack(next.bvid, next.cid, lastQuality);
});
audio.addEventListener("error", () => {
  if (!wantsPlayback || stallCacheController || usePlayerStore.getState().currentIndex < 0 || fallbackFromHls()) return;
  const src = audio.currentSrc || audio.src;
  if (!retried) {
    // 元数据仍在但缓存条目可能已被系统回收，改用在线地址。
    if (src.startsWith(OFFLINE_ORIGIN)) streamFallback = true;
    retried = true;
    void loadCurrent(recoveryPosition ?? audio.currentTime, canplaySeen ? undefined : startupDeadline);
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
