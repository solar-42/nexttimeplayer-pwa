import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// 路径经变量传入，避免 Vite 将字面量 new URL("...", import.meta.url) 当作资源引用
// 改写为相对 jsdom document URL 的地址，导致无法读取磁盘上的 CSS 文件
const indexCssPath = "../index.css";
const css = readFileSync(fileURLToPath(new URL(indexCssPath, import.meta.url)), "utf8");

describe("暖纸 design tokens", () => {
  it("defines warm-paper semantic colors through light-dark()", () => {
    for (const [light, dark] of [
      ["#FAF7F2", "#17130E"],
      ["#FFFEFA", "#211C15"],
      ["#F2EEE7", "#2D2720"],
      ["#FFFFFF", "#3A332A"],
      ["#232019", "#F3EDE3"],
      ["#6E675C", "#ABA192"],
      ["#A69E90", "#6F675A"],
      ["#E8E2D7", "#3B342A"],
      ["#C0392B", "#E4675A"],
      ["#2F7A4E", "#6FBF8E"],
      ["#3E6685", "#7FA0BC"],
    ]) {
      expect(css).toContain(`light-dark(${light}, ${dark})`);
    }
    for (const name of [
      "bg",
      "surface",
      "fill",
      "raise",
      "ink",
      "ink-2",
      "ink-3",
      "line",
      "accent",
      "accent-text",
      "accent-fill",
      "accent-wash",
      "accent-border",
      "on-accent",
      "danger",
      "success",
      "info",
    ]) {
      expect(css).toContain(`--color-${name}:`);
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

  it("ships the six accent palettes, card/control radii and the serif display utility", () => {
    expect(css).toContain(":root[data-accent=\"salt\"]");
    expect(css).toContain(":root[data-accent=\"rose\"]");
    expect(css).toContain(":root[data-accent=\"apricot\"]");
    expect(css).toContain(":root[data-accent=\"caramel\"]");
    expect(css).toContain(":root[data-accent=\"wisteria\"]");
    for (const value of [
      "#3F6B52",
      "#9CC3A3",
      "#E7EFE5",
      "#3E6685",
      "#9DBDD8",
      "#E4ECF3",
      "#8C4A5E",
      "#D8A2B2",
      "#F3E5E9",
      "#9A6226",
      "#DDB381",
      "#F5EADC",
      "#B35D08",
      "#F0B268",
      "#F8E7CF",
      "#6E5A8E",
      "#BBA7DB",
      "#EDE7F5",
    ]) {
      expect(css).toContain(value);
    }
    expect(css).toContain("--radius-card: 1.25rem");
    expect(css).toContain("--radius-control: 0.75rem");
    expect(css).toContain("@utility font-display");
    expect(css).toContain("Songti SC");
  });
});
