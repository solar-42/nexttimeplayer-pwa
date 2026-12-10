import type { EventRecord, Track } from "@nexttimeplayer/shared";
import { create } from "zustand";
import { biliApi, isBilibiliUrl } from "./bili";
import { getSettings } from "./db";
import { buildQueue, type BiliSource } from "./matching";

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
  playEvent: (event: EventRecord, sourceIndex?: number) => Promise<void>;
  playTrackAt: (index: number) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (seconds: number) => void;
  stop: () => void;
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

  async playEvent(event, sourceIndex) {
    set({ loading: true, error: null });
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
    if (sources.length === 0) {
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

  stop() {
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
    });
    clearSnapshot();
  },
}));

const audio = new Audio();
audio.preload = "auto";

export function getPlayerAudio(): HTMLAudioElement {
  return audio;
}

async function loadCurrent(): Promise<void> {
  const state = usePlayerStore.getState();
  const track = state.queue[state.currentIndex];
  if (track === undefined) return;
  usePlayerStore.setState({ loading: true, error: null, position: 0, buffered: 0, duration: track.durationSeconds });
  const settings = await getSettings().catch(() => null);
  const quality = settings?.audioQuality ?? "high";
  audio.src = biliApi.streamUrl(track.bvid, track.cid, quality);
  audio.load();
  try {
    await audio.play();
  } catch {
    // 自动播放被浏览器拦截时保持暂停，等待用户手势
  }
}

audio.addEventListener("canplay", () => {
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
  usePlayerStore.setState({ playing: true });
});
audio.addEventListener("pause", () => {
  usePlayerStore.setState({ playing: false });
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
