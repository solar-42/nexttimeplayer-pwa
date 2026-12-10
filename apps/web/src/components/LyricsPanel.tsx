import type { Track } from "@nexttimeplayer/shared";
import { useEffect, useRef, useState } from "react";
import { useCatalogStore } from "../lib/catalogStore";
import { getSettings } from "../lib/db";
import { loadLyrics, rememberPreferredLan, type LyricsResult } from "../lib/lyrics";
import { usePlayerStore } from "../lib/playerStore";

function currentLineIndex(lines: Array<{ from: number }>, position: number): number {
  let index = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined || line.from > position) break;
    index = i;
  }
  return index;
}

export function LyricsPanel({ track }: { track: Track }) {
  const [result, setResult] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const position = usePlayerStore((s) => s.position);
  const seek = usePlayerStore((s) => s.seek);
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const playTrackAt = usePlayerStore((s) => s.playTrackAt);
  const events = useCatalogStore((s) => s.events);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef({ at: 0, text: "" });
  const seqRef = useRef(0);
  const [liveText, setLiveText] = useState("");

  useEffect(() => {
    let cancelled = false;
    // 切换轨道即递增代际：作废仍在途的手动刷新/切轨请求
    seqRef.current += 1;
    setResult(null);
    setLoading(true);
    void (async () => {
      const settings = await getSettings().catch(() => null);
      if (cancelled) return;
      const next = await loadLyrics({ bvid: track.bvid, cid: track.cid, cookie: settings?.biliCookie ?? null });
      if (cancelled) return;
      setResult(next);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [track.bvid, track.cid]);

  const fetchLyrics = async (options: { lan?: string; force?: boolean }) => {
    // 入口即递增代际，镜像 playerStore 的 loadToken 约定：只有最后发起的那次请求可写回状态
    const seq = ++seqRef.current;
    setLoading(true);
    const settings = await getSettings().catch(() => null);
    if (seq !== seqRef.current) return;
    const next = await loadLyrics({
      bvid: track.bvid,
      cid: track.cid,
      cookie: settings?.biliCookie ?? null,
      lan: options.lan,
      force: options.force ?? false,
    });
    if (seq !== seqRef.current) return;
    setResult(next);
    setLoading(false);
  };

  const lines = result?.status === "ok" ? result.lines : [];
  const activeIndex = currentLineIndex(lines, position);

  useEffect(() => {
    if (activeIndex < 0) return;
    const container = scrollRef.current;
    const line = container?.children[activeIndex];
    if (container === null || line === undefined) return;
    const el = line as HTMLElement;
    // 规格要求 rAF 即时滚动（不用平滑滚动）
    const raf = requestAnimationFrame(() => {
      container.scrollTop = Math.max(0, el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2);
    });
    return () => cancelAnimationFrame(raf);
  }, [activeIndex]);

  useEffect(() => {
    if (result?.status !== "ok" || activeIndex < 0) return;
    const text = result.lines[activeIndex]?.content ?? "";
    const now = Date.now();
    if (text === liveRef.current.text || now - liveRef.current.at < 1000) return;
    liveRef.current = { at: now, text };
    setLiveText(text);
  }, [activeIndex, result]);

  if (loading && result === null) {
    return <p className="text-center text-xs text-ink-2">正在获取字幕…</p>;
  }
  if (result === null) return null;

  if (result.status === "ok") {
    return (
      <section aria-label="歌词" className="space-y-2">
        <div className="flex items-center justify-between text-xs text-ink-2">
          <span>{result.source === "cache" ? "歌词（缓存）" : "歌词"}</span>
          <span className="flex items-center gap-2">
            {result.tracks.length > 1 ? (
              <select
                aria-label="字幕轨"
                value={result.lan}
                onChange={(e) => {
                  const lan = e.currentTarget.value;
                  rememberPreferredLan(track.bvid, track.cid, lan);
                  void fetchLyrics({ lan, force: true });
                }}
                className="min-h-11 rounded-lg border border-line bg-surface px-1 text-xs"
              >
                {result.tracks.map((t) => (
                  <option key={t.lan} value={t.lan}>
                    {t.lanDoc !== "" ? t.lanDoc : t.lan}
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="button"
              onClick={() => void fetchLyrics({ lan: result.lan, force: true })}
              className="min-h-11 rounded-lg border border-line px-2 text-xs"
            >
              刷新字幕
            </button>
          </span>
        </div>
        <div ref={scrollRef} className="h-64 overflow-y-auto text-center font-serif-cn">
          {result.lines.map((line, index) => (
            <button
              key={`${line.from}:${index}`}
              type="button"
              aria-current={index === activeIndex ? "true" : undefined}
              onClick={() => seek(line.from)}
              className={`block min-h-11 w-full px-4 py-1.5 text-sm ${
                index === activeIndex ? "font-medium text-accent" : "text-ink-2"
              }`}
            >
              {line.content}
            </button>
          ))}
        </div>
        <p className="sr-only" aria-live="polite">
          {liveText}
        </p>
      </section>
    );
  }

  const pages = queue
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.bvid === track.bvid && item.sourceIndex === track.sourceIndex);
  const event = events.find((e) => e.id === track.eventId);
  const setlistTitles =
    event?.data.setlist.flatMap((entry) => entry.parts.map((part) => part.title)).filter((t) => t !== "") ?? [];
  return (
    <section aria-label="歌词降级" className="space-y-3 rounded-xl border border-line bg-surface p-4 text-center">
      <p className="text-xs text-ink-2">
        {result.reason === "maybe-login"
          ? "未获取到字幕，可能需要重新登录 B站 或该视频无字幕"
          : "未获取到字幕"}
      </p>
      <button
        type="button"
        onClick={() => void fetchLyrics({ force: true })}
        className="min-h-11 rounded-lg border border-line px-3 text-xs text-ink-2"
      >
        重试获取字幕
      </button>
      {pages.length > 1 ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-ink-2">本视频分P列表</p>
          <div className="flex flex-wrap justify-center gap-1">
            {pages.map(({ item, index }) => (
              <button
                key={`${item.trackKey}:${index}`}
                type="button"
                onClick={() => playTrackAt(index)}
                className={`min-h-11 rounded-lg border px-2 text-xs ${
                  index === currentIndex ? "border-accent text-accent" : "border-line text-ink-2"
                }`}
              >
                {item.title}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {setlistTitles.length > 0 ? <p className="text-xs text-ink-2">歌单：{setlistTitles.join(" · ")}</p> : null}
    </section>
  );
}
