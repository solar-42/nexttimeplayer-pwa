import { describe, expect, it } from "vitest";
import { BVID_RE, biliResolveResponseSchema, trackKeyOf } from "../index";

const sample = {
  bvid: "BV1Md4y1T7VW",
  title: "房东的猫《云烟成雨》现场",
  desc: "",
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

  it("exports BVID_RE matching canonical BV ids only", () => {
    expect(BVID_RE.test("BV1Md4y1T7VW")).toBe(true);
    expect(BVID_RE.test("BV1Md4y1T7V")).toBe(false);
    expect(BVID_RE.test("bv1Md4y1T7VW")).toBe(false);
  });

  it("joins track keys as bvid:cid", () => {
    expect(trackKeyOf("BV1Md4y1T7VW", "123456")).toBe("BV1Md4y1T7VW:123456");
  });
});
