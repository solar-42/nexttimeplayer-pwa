import { create } from "zustand";
import { db, type FavoriteRow } from "./db";

// 收藏的现场演出：本地持久化在 IndexedDB favorites 表（eventId + 收藏时间），
// 首页「我的收藏」按收藏时间倒序。zustand store 做跨页面状态同步，
// 详情页/列表星标切换后各处即时更新。

interface FavoritesState {
  loaded: boolean;
  favorites: FavoriteRow[];
  load: () => Promise<void>;
  toggle: (eventId: string) => Promise<void>;
}

let loadPromise: Promise<void> | null = null;

export const useFavoritesStore = create<FavoritesState>((set, get) => ({
  loaded: false,
  favorites: [],

  async load() {
    if (get().loaded) return;
    loadPromise ??= (async () => {
      try {
        const rows = await db.favorites.orderBy("favoritedAt").reverse().toArray();
        set({ favorites: rows, loaded: true });
      } catch (error) {
        console.error("读取收藏失败", error);
        set({ loaded: true });
      } finally {
        loadPromise = null;
      }
    })();
    await loadPromise;
  },

  async toggle(eventId) {
    await get().load();
    const existing = get().favorites.find((f) => f.eventId === eventId);
    if (existing !== undefined) {
      set({ favorites: get().favorites.filter((f) => f.eventId !== eventId) });
      try {
        await db.favorites.delete(eventId);
      } catch (error) {
        console.error("取消收藏失败", error);
        set({ favorites: [existing, ...get().favorites].sort((a, b) => b.favoritedAt - a.favoritedAt) });
      }
    } else {
      const row: FavoriteRow = { eventId, favoritedAt: Date.now() };
      set({ favorites: [row, ...get().favorites] });
      try {
        await db.favorites.put(row);
      } catch (error) {
        console.error("收藏失败", error);
        set({ favorites: get().favorites.filter((f) => f.eventId !== eventId) });
      }
    }
  },
}));

export function useIsFavorite(eventId: string): boolean {
  return useFavoritesStore((s) => s.favorites.some((f) => f.eventId === eventId));
}
