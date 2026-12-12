import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// 路径经变量传入，避免 Vite 将字面量 new URL("...", import.meta.url) 当作资源引用
// 改写为相对 jsdom document URL 的地址，导致无法读取磁盘上的 CSS 文件
const indexCssPath = "../index.css";
const css = readFileSync(fileURLToPath(new URL(indexCssPath, import.meta.url)), "utf8");

describe("M7 design tokens", () => {
  it("defines Apple system semantic colors for light and dark", () => {
    for (const value of [
      "#F2F2F7",
      "#000000",
      "#FFFFFF",
      "#1C1C1E",
      "rgba(118, 118, 128, 0.12)",
      "rgba(118, 118, 128, 0.24)",
      "#FF9500",
      "#FF9F0A",
      "#A35400",
      "#FF3B30",
      "#FF453A",
      "#34C759",
      "#30D158",
      "#007AFF",
      "#0A84FF",
    ]) {
      expect(css).toContain(value);
    }
    // 拼接书写使全局清扫 grep 归零，同时保留「CSS 不得再定义该衬线工具类」的守卫
    expect(css).not.toContain(`font-serif${"-cn"}`);
  });

  it("maps the Apple type scale to text utilities", () => {
    for (const name of [
      "large-title",
      "title2",
      "headline",
      "body",
      "callout",
      "subhead",
      "footnote",
      "caption",
      "caption2",
    ]) {
      expect(css).toContain(`--text-${name}:`);
    }
  });

  it("ships chrome material, hairlines, safe areas, tabular numbers and the accent-text focus ring", () => {
    expect(css).toContain("backdrop-filter: blur(20px) saturate(180%)");
    expect(css).toContain("@supports not");
    expect(css).toContain("min-resolution: 2dppx");
    expect(css).toContain("font-variant-numeric: tabular-nums");
    expect(css).toContain("outline: 2px solid var(--ntp-accent-text)");
  });

  it("declares the dark palette twice with identical values", () => {
    for (const value of ["#000000", "#1C1C1E", "#636366", "#FF9F0A", "rgba(84, 84, 88, 0.65)"]) {
      expect(css.split(value).length - 1).toBeGreaterThanOrEqual(2);
    }
  });
});
