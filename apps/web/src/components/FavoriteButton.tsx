import { useEffect } from "react";
import { useFavoritesStore, useIsFavorite } from "../lib/favorites";
import { Star, StarFill } from "./icons";
import { Button } from "./ui/Button";

/** 列表行内的小星标切换（不触发行跳转，按钮与链接同级） */
export function FavoriteStarButton({ eventId, title }: { eventId: string; title: string }) {
  const favorite = useIsFavorite(eventId);
  const toggle = useFavoritesStore((s) => s.toggle);
  const load = useFavoritesStore((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <button
      type="button"
      aria-label={favorite ? `取消收藏${title}` : `收藏${title}`}
      aria-pressed={favorite}
      onClick={() => void toggle(eventId)}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-control transition-colors duration-150 hover:bg-fill active:bg-fill ${
        favorite ? "text-accent-text" : "text-ink-3"
      }`}
    >
      {favorite ? <StarFill size={20} /> : <Star size={20} />}
    </button>
  );
}

/** 详情页的收藏按钮（带文字） */
export function FavoriteToggleButton({ eventId, className = "" }: { eventId: string; className?: string }) {
  const favorite = useIsFavorite(eventId);
  const toggle = useFavoritesStore((s) => s.toggle);
  const load = useFavoritesStore((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Button
      variant="tinted"
      aria-pressed={favorite}
      onClick={() => void toggle(eventId)}
      className={className}
    >
      {favorite ? <StarFill size={17} /> : <Star size={17} />}
      {favorite ? "已收藏" : "收藏"}
    </Button>
  );
}
