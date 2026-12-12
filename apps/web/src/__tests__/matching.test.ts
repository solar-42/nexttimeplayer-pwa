import type { BiliResolveResponse, SetlistEntry } from "@nexttimeplayer/shared";
import { describe, expect, it } from "vitest";
import { buildQueue, normalizeTitle, type BiliSource } from "../lib/matching";

const entryA: SetlistEntry = {
  id: "49307814-94f9-5696-b157-decd1cfc3a2e",
  position: 1,
  section: "main",
  parts: [{ title: "秋酿" }],
};
const entryB: SetlistEntry = {
  id: "5b2f1f7e-9a7e-4cbd-8f5a-2c9f0d1a3b4c",
  position: 2,
  section: "main",
  parts: [{ title: "云烟成雨" }],
};

function resolveFixture(overrides: Partial<BiliResolveResponse> = {}): BiliResolveResponse {
  return {
    bvid: "BV1Md4y1T7VW",
    title: "房东的猫 长春站 live",
    desc: "秋酿 云烟成雨",
    pic: "",
    duration: 600,
    pages: [{ cid: "111", page: 1, part: "", duration: 600 }],
    ...overrides,
  };
}

function source(label: string, resolve: BiliResolveResponse): BiliSource {
  return { label, url: `https://www.bilibili.com/video/${resolve.bvid}/`, resolve };
}

describe("normalizeTitle", () => {
  it("strips noise words, punctuation and whitespace", () => {
    expect(normalizeTitle("【4K修复】房东的猫《云烟成雨》官方完整版 1080P")).toBe("修复云烟成雨");
  });
});

describe("buildQueue", () => {
  it("matches a single-page link by title/desc containment", () => {
    const queue = buildQueue("evt", [source("长春站全场", resolveFixture())], [entryA]);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.title).toBe("房东的猫 长春站 live");
    expect(queue[0]?.setlistMatch).toEqual({
      entryId: entryA.id,
      position: 1,
      songTitle: "秋酿",
      isAlternate: false,
    });
  });

  it("creates one track per page and orders by setlist position", () => {
    const resolve = resolveFixture({
      pages: [
        { cid: "111", page: 1, part: "云烟成雨", duration: 300 },
        { cid: "222", page: 2, part: "秋酿", duration: 300 },
      ],
    });
    const queue = buildQueue("evt", [source("全场", resolve)], [entryA, entryB]);
    expect(queue.map((t) => t.title)).toEqual(["秋酿", "云烟成雨"]);
    expect(queue[0]?.cid).toBe("222");
  });

  it("falls back to the video title when a part is empty and matches via desc", () => {
    const resolve = resolveFixture({
      pages: [{ cid: "111", page: 1, part: "", duration: 300 }],
    });
    const queue = buildQueue("evt", [source("全场", resolve)], [entryB]);
    expect(queue[0]?.title).toBe("房东的猫 长春站 live");
    expect(queue[0]?.setlistMatch?.position).toBe(2);
  });

  it("accepts a fuzzy match above the similarity floor", () => {
    const resolve = resolveFixture({ desc: "云烟成兩 现场" });
    const queue = buildQueue("evt", [source("全场", resolve)], [entryB]);
    expect(queue[0]?.setlistMatch?.songTitle).toBe("云烟成雨");
  });

  it("marks duplicate hits as alternate versions with the part weight winning", () => {
    const direct = resolveFixture({
      bvid: "BV1AAAAAAAAA",
      pages: [{ cid: "111", page: 1, part: "", duration: 300 }],
    });
    const multi = resolveFixture({
      bvid: "BV1BBBBBBBBB",
      desc: "",
      pages: [{ cid: "222", page: 1, part: "秋酿", duration: 300 }],
    });
    const queue = buildQueue("evt", [source("链接一", direct), source("链接二", multi)], [entryA]);
    const winner = queue.find((t) => t.setlistMatch && !t.setlistMatch.isAlternate);
    expect(winner?.bvid).toBe("BV1BBBBBBBBB");
    const alternate = queue.find((t) => t.setlistMatch?.isAlternate);
    expect(alternate?.bvid).toBe("BV1AAAAAAAAA");
  });

  it("appends unmatched tracks after matched ones by source and page", () => {
    const extra = resolveFixture({
      bvid: "BV1CCCCCCCCC",
      title: "幕后花絮",
      desc: "",
      pages: [{ cid: "333", page: 1, part: "", duration: 60 }],
    });
    const multi = resolveFixture({
      pages: [
        { cid: "111", page: 1, part: "云烟成雨", duration: 300 },
        { cid: "222", page: 2, part: "安歌", duration: 120 },
      ],
    });
    const queue = buildQueue("evt", [source("花絮", extra), source("全场", multi)], [entryB]);
    expect(queue.map((t) => t.title)).toEqual(["云烟成雨", "幕后花絮", "安歌"]);
  });

  it("keeps every track playable even with an empty setlist", () => {
    const queue = buildQueue("evt", [source("全场", resolveFixture())], []);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.setlistMatch).toBeNull();
  });
});
