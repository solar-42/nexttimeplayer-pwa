import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveMock } = vi.hoisted(() => ({ resolveMock: vi.fn() }));

vi.mock("../lib/bili", () => ({
  isBilibiliUrl: (url: string) => /bilibili\.com|b23\.tv/.test(url),
  biliApi: { resolve: (url: string) => resolveMock(url) },
}));

import { eventCoverPic, firstBiliVideoUrl } from "../lib/eventCover";

type EventArg = Parameters<typeof firstBiliVideoUrl>[0];

function makeEvent(links: Array<{ label: string; url: string; kind: string }>, extra: Record<string, unknown> = {}): EventArg {
  return { id: "evt-1", data: { links, ...extra } } as unknown as EventArg;
}

beforeEach(() => {
  resolveMock.mockReset();
});

describe("firstBiliVideoUrl", () => {
  it("prefers a kind=video B站 link over earlier other-kind links", () => {
    const event = makeEvent([
      { label: "外链", url: "https://example.com/a", kind: "video" },
      { label: "较早的B站", url: "https://www.bilibili.com/video/BV1a/", kind: "other" },
      { label: "现场视频", url: "https://www.bilibili.com/video/BV1b/", kind: "video" },
    ]);
    expect(firstBiliVideoUrl(event)).toBe("https://www.bilibili.com/video/BV1b/");
  });

  it("falls back to the first B站 link when every link is kind=other", () => {
    const event = makeEvent([
      { label: "外链", url: "https://example.com/a", kind: "other" },
      { label: "全场", url: "https://www.bilibili.com/video/BV1a/", kind: "other" },
      { label: "饭拍", url: "https://b23.tv/xyz", kind: "other" },
    ]);
    expect(firstBiliVideoUrl(event)).toBe("https://www.bilibili.com/video/BV1a/");
  });

  it("returns null when there is no B站 link", () => {
    const event = makeEvent([{ label: "外链", url: "https://example.com/a", kind: "other" }]);
    expect(firstBiliVideoUrl(event)).toBeNull();
  });
});

describe("eventCoverPic", () => {
  it("uses the cover carried by the event data without resolving", async () => {
    const event = makeEvent([{ label: "全场", url: "https://www.bilibili.com/video/BV1c/", kind: "video" }], {
      cover: "https://i0.hdslb.com/bfs/archive/direct.jpg",
    });
    await expect(eventCoverPic(event)).resolves.toBe("https://i0.hdslb.com/bfs/archive/direct.jpg");
    expect(resolveMock).not.toHaveBeenCalled();
  });

  it("resolves the first B站 video pic and caches it per URL", async () => {
    resolveMock.mockResolvedValue({ pic: "https://i0.hdslb.com/bfs/archive/resolved.jpg" });
    const event = makeEvent([{ label: "全场", url: "https://www.bilibili.com/video/BV1d/", kind: "other" }]);
    await expect(eventCoverPic(event)).resolves.toBe("https://i0.hdslb.com/bfs/archive/resolved.jpg");
    await expect(eventCoverPic(event)).resolves.toBe("https://i0.hdslb.com/bfs/archive/resolved.jpg");
    expect(resolveMock).toHaveBeenCalledTimes(1);
  });

  it("returns null when resolution fails, keeping the gradient fallback", async () => {
    resolveMock.mockRejectedValue(new Error("offline"));
    const event = makeEvent([{ label: "全场", url: "https://www.bilibili.com/video/BV1e/", kind: "video" }]);
    await expect(eventCoverPic(event)).resolves.toBeNull();
  });

  it("returns null when there is no usable source", async () => {
    const event = makeEvent([]);
    await expect(eventCoverPic(event)).resolves.toBeNull();
    expect(resolveMock).not.toHaveBeenCalled();
  });
});
