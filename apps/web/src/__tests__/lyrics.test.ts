import { beforeEach, describe, expect, it, vi } from "vitest";
import { biliApi } from "../lib/bili";
import { db } from "../lib/db";
import { getPreferredLan, loadLyrics, pickSubtitleTrack, rememberPreferredLan } from "../lib/lyrics";

vi.mock("../lib/bili", () => ({
  biliApi: {
    subtitles: vi.fn(async () => ({
      subtitles: [
        { lan: "zh-CN", lanDoc: "中文（中国）", url: "https://i0.hdslb.com/zh-CN.json" },
        { lan: "ai-zh", lanDoc: "中文（AI生成）", url: "https://i0.hdslb.com/ai-zh.json" },
      ],
    })),
    subtitle: vi.fn(async () => ({
      body: [
        { from: 3, to: 6, content: "第二句" },
        { from: 0, to: 3, content: "第一句" },
      ],
    })),
  },
}));

const tracks = [
  { lan: "en-US", lanDoc: "English", url: "https://i0.hdslb.com/en.json" },
  { lan: "zh-CN", lanDoc: "中文（中国）", url: "https://i0.hdslb.com/zh.json" },
  { lan: "ai-zh", lanDoc: "中文（AI生成）", url: "https://i0.hdslb.com/ai.json" },
];

beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.clear();
  await db.lyricsCache.clear();
});

describe("pickSubtitleTrack", () => {
  it("prioritizes ai-zh, then zh-CN, then zh-*, then the first track", () => {
    expect(pickSubtitleTrack(tracks, null)?.lan).toBe("ai-zh");
    expect(pickSubtitleTrack(tracks.slice(0, 2), null)?.lan).toBe("zh-CN");
    expect(pickSubtitleTrack([tracks[0]!, { lan: "zh-TW", lanDoc: "", url: "https://i0.hdslb.com/tw.json" }], null)?.lan).toBe("zh-TW");
    expect(pickSubtitleTrack([tracks[0]!], null)?.lan).toBe("en-US");
    expect(pickSubtitleTrack([], null)).toBeNull();
  });

  it("honors a preferred track when it still exists", () => {
    expect(pickSubtitleTrack(tracks, "zh-CN")?.lan).toBe("zh-CN");
    expect(pickSubtitleTrack(tracks, "ja-JP")?.lan).toBe("ai-zh");
  });
});

describe("轨道偏好记忆", () => {
  it("remembers and reads per-video manual choices", () => {
    rememberPreferredLan("BV1Md4y1T7VW", "111", "zh-CN");
    expect(getPreferredLan("BV1Md4y1T7VW", "111")).toBe("zh-CN");
    expect(getPreferredLan("BV1Md4y1T7VW", "222")).toBeNull();
    rememberPreferredLan("BV1Md4y1T7VW", "111", "ai-zh");
    expect(getPreferredLan("BV1Md4y1T7VW", "111")).toBe("ai-zh");
  });

  it("caps stored preferences at 200 videos", () => {
    for (let i = 0; i < 210; i += 1) rememberPreferredLan("BV1Md4y1T7VW", String(i), "zh-CN");
    expect(getPreferredLan("BV1Md4y1T7VW", "9")).toBeNull();
    expect(getPreferredLan("BV1Md4y1T7VW", "209")).toBe("zh-CN");
  });
});

describe("loadLyrics", () => {
  it("fetches the prioritized track, sorts lines and caches them", async () => {
    const result = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.lan).toBe("ai-zh");
    expect(result.lines.map((l) => l.content)).toEqual(["第一句", "第二句"]);
    expect(result.source).toBe("network");
    expect(await db.lyricsCache.get("BV1Md4y1T7VW:111:ai-zh")).toBeDefined();
    // 二次调用：列表重取但字幕体走缓存
    const again = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null });
    expect(again.status).toBe("ok");
    if (again.status === "ok") expect(again.source).toBe("cache");
    expect(vi.mocked(biliApi.subtitle)).toHaveBeenCalledTimes(1);
  });

  it("bypasses the cache on force", async () => {
    await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null });
    await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null, force: true });
    expect(vi.mocked(biliApi.subtitle)).toHaveBeenCalledTimes(2);
  });

  it("uses a manual lan choice and skips the priority pick", async () => {
    const result = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null, lan: "zh-CN" });
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.lan).toBe("zh-CN");
    expect(vi.mocked(biliApi.subtitle)).toHaveBeenCalledWith("https://i0.hdslb.com/zh-CN.json");
  });

  it("falls back to lyricsCache when the subtitle list request throws", async () => {
    await db.lyricsCache.put({
      key: "BV1Md4y1T7VW:111:ai-zh",
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      lan: "ai-zh",
      body: [{ from: 0, to: 1, content: "缓存句" }],
      fetchedAt: Date.now(),
    });
    vi.mocked(biliApi.subtitles).mockRejectedValueOnce(new Error("subtitles -> HTTP 502"));
    const result = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.source).toBe("cache");
    expect(result.lines[0]?.content).toBe("缓存句");
    expect(result.tracks).toEqual([]);
    // 自动选中的轨道不写入偏好，只有手动选择才记忆
    expect(getPreferredLan("BV1Md4y1T7VW", "111")).toBeNull();
  });

  it("prefers the remembered lan over the newest row when falling back", async () => {
    await db.lyricsCache.put({
      key: "BV1Md4y1T7VW:111:zh-CN",
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      lan: "zh-CN",
      body: [{ from: 0, to: 1, content: "中文句" }],
      fetchedAt: 1000,
    });
    await db.lyricsCache.put({
      key: "BV1Md4y1T7VW:111:ai-zh",
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      lan: "ai-zh",
      body: [{ from: 0, to: 1, content: "AI句" }],
      fetchedAt: 2000,
    });
    rememberPreferredLan("BV1Md4y1T7VW", "111", "zh-CN");
    vi.mocked(biliApi.subtitles).mockRejectedValueOnce(new Error("subtitles -> HTTP 502"));
    const result = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null, force: true });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.lan).toBe("zh-CN");
    expect(result.lines[0]?.content).toBe("中文句");
  });

  it("picks the most recently fetched cached row when no preference exists", async () => {
    await db.lyricsCache.put({
      key: "BV1Md4y1T7VW:111:zh-CN",
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      lan: "zh-CN",
      body: [{ from: 0, to: 1, content: "旧句" }],
      fetchedAt: 1000,
    });
    await db.lyricsCache.put({
      key: "BV1Md4y1T7VW:111:ai-zh",
      bvid: "BV1Md4y1T7VW",
      cid: "111",
      lan: "ai-zh",
      body: [{ from: 0, to: 1, content: "新句" }],
      fetchedAt: 2000,
    });
    vi.mocked(biliApi.subtitles).mockRejectedValueOnce(new Error("subtitles -> HTTP 502"));
    const result = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.lan).toBe("ai-zh");
    expect(result.lines[0]?.content).toBe("新句");
  });

  it("distinguishes guest, possibly-expired-cookie and error states", async () => {
    vi.mocked(biliApi.subtitles).mockResolvedValueOnce({ subtitles: [] });
    const guest = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null });
    expect(guest.status === "none" && guest.reason === "no-tracks").toBe(true);
    vi.mocked(biliApi.subtitles).mockResolvedValueOnce({ subtitles: [] });
    const expired = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: "SESSDATA=x" });
    expect(expired.status === "none" && expired.reason === "maybe-login").toBe(true);
    vi.mocked(biliApi.subtitles).mockRejectedValueOnce(new Error("subtitles -> HTTP 502"));
    const failed = await loadLyrics({ bvid: "BV1Md4y1T7VW", cid: "111", cookie: null });
    expect(failed.status === "none" && failed.reason === "error").toBe(true);
  });
});
