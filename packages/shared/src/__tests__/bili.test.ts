import { describe, expect, it } from "vitest";
import {
  BVID_RE,
  biliResolveResponseSchema,
  biliSubtitleBodySchema,
  biliSubtitlesResponseSchema,
  trackKeyOf,
} from "../index";

const sample = {
  bvid: "BV1Md4y1T7VW",
  title: "房东的猫《云烟成雨》现场",
  desc: "",
  pic: "https://i0.hdslb.com/bfs/archive/cover.jpg",
  duration: 300,
  pages: [{ cid: 123456, page: 1, part: "P1 云烟成雨", duration: 300 }],
};

describe("B站 resolve 契约", () => {
  it("parses a well-formed payload and normalizes cid to string", () => {
    const parsed = biliResolveResponseSchema.parse(sample);
    expect(parsed.pages[0]?.cid).toBe("123456");
    expect(parsed.pages[0]?.part).toBe("P1 云烟成雨");
  });

  it("rejects malformed bvid", () => {
    expect(biliResolveResponseSchema.safeParse({ ...sample, bvid: "BVbad" }).success).toBe(false);
  });

  it("rejects an empty pages array", () => {
    expect(biliResolveResponseSchema.safeParse({ ...sample, pages: [] }).success).toBe(false);
  });

  it("keeps the pic and defaults it to an empty string when absent", () => {
    const { pic, ...withoutPic } = sample;
    expect(biliResolveResponseSchema.parse(sample).pic).toBe(pic);
    expect(biliResolveResponseSchema.parse(withoutPic).pic).toBe("");
  });

  it("exports BVID_RE matching canonical BV ids only", () => {
    expect(BVID_RE.test("BV1Md4y1T7VW")).toBe(true);
    expect(BVID_RE.test("BV1Md4y1T7V")).toBe(false);
    expect(BVID_RE.test("bv1Md4y1T7VW")).toBe(false);
  });

  it("joins track keys as bvid:cid", () => {
    expect(trackKeyOf("BV1Md4y1T7VW", "123456")).toBe("BV1Md4y1T7VW:123456");
  });
});

describe("字幕契约", () => {
  it("parses subtitle track lists and subtitle bodies", () => {
    const tracks = biliSubtitlesResponseSchema.parse({
      subtitles: [{ lan: "ai-zh", lanDoc: "中文（AI生成）", url: "https://i0.hdslb.com/bfs/subtitle/a.json" }],
    });
    expect(tracks.subtitles[0]?.lan).toBe("ai-zh");
    const body = biliSubtitleBodySchema.parse({
      body: [
        { from: 0, to: 3.5, content: "第一句", location: 2 },
        { from: 3.5, to: 7, content: "第二句" },
      ],
    });
    // 上游多余字段被剥离
    expect(body.body[0]).toEqual({ from: 0, to: 3.5, content: "第一句" });
  });

  it("rejects tracks with unusable urls and non-numeric timing", () => {
    expect(() =>
      biliSubtitlesResponseSchema.parse({ subtitles: [{ lan: "ai-zh", lanDoc: "", url: "notaurl" }] }),
    ).toThrow();
    expect(() => biliSubtitleBodySchema.parse({ body: [{ from: "0", to: 1, content: "x" }] })).toThrow();
  });
});
