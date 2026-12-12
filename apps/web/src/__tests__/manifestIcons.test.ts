import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function repoFile(relative: string): string {
  return fileURLToPath(new URL(relative, import.meta.url));
}

describe("PWA 图标与安装配置", () => {
  it("keeps 192/512/apple/maskable icons present and non-empty", () => {
    for (const icon of [
      "icon-192.png",
      "icon-512.png",
      "apple-touch-icon.png",
      "maskable-192.png",
      "maskable-512.png",
      "nexttime-icon.svg",
    ]) {
      const stats = statSync(repoFile(`../../public/icons/${icon}`));
      expect(stats.size).toBeGreaterThan(0);
    }
  });

  it("manifest declares any + maskable PNG icons and the V3 SVG", () => {
    const viteConfig = readFileSync(repoFile("../../vite.config.ts"), "utf8");
    expect(viteConfig).toContain("/icons/icon-192.png");
    expect(viteConfig).toContain('sizes: "192x192"');
    expect(viteConfig).toContain("/icons/icon-512.png");
    expect(viteConfig).toContain('sizes: "512x512"');
    expect(viteConfig).toContain("/icons/maskable-192.png");
    expect(viteConfig).toContain("/icons/maskable-512.png");
    expect(viteConfig).toContain('purpose: "maskable"');
    expect(viteConfig).toContain("/icons/nexttime-icon.svg");
    expect(viteConfig).toContain('background_color: "#FAF7F2"');
    expect(viteConfig).toContain('theme_color: "#FAF7F2"');
    const html = readFileSync(repoFile("../../index.html"), "utf8");
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="mobile-web-app-capable"');
    expect(html).toContain("viewport-fit=cover");
  });
});
