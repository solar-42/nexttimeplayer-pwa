import { describe, expect, it } from "vitest";
import { formatBytes, formatClock, setlistMatchLabel } from "../lib/format";

describe("formatClock", () => {
  it("formats seconds as mm:ss", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(245)).toBe("04:05");
    expect(formatClock(Number.NaN)).toBe("00:00");
    expect(formatClock(-3)).toBe("00:00");
  });
});

describe("setlistMatchLabel", () => {
  it("renders primary and alternate badges", () => {
    expect(setlistMatchLabel({ entryId: "x", position: 3, songTitle: "秋酿", isAlternate: false })).toBe(
      "歌单第 3 首 · 秋酿",
    );
    expect(setlistMatchLabel({ entryId: "x", position: 3, songTitle: "秋酿", isAlternate: true })).toBe(
      "另一版本 · 歌单第 3 首",
    );
  });
});

describe("formatBytes", () => {
  it("formats byte counts across units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3.5 * 1024 * 1024)).toBe("3.5 MB");
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe("2.00 GB");
  });
});
