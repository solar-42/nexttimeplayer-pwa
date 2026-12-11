import { readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function repoFile(relative: string): string {
  return fileURLToPath(new URL(relative, import.meta.url));
}

describe("PWA 图标与安装配置", () => {
  it("192/512/apple 图标存在且非空", () => {
    for (const icon of ["icon-192.png", "icon-512.png", "apple-touch-icon.png"]) {
      const stats = statSync(repoFile(`../../public/icons/${icon}`));
      expect(stats.size).toBeGreaterThan(0);
    }
  });

  it("manifest 声明 PNG 图标与 apple meta", () => {
    const viteConfig = readFileSync(repoFile("../../vite.config.ts"), "utf8");
    expect(viteConfig).toContain("/icons/icon-192.png");
    expect(viteConfig).toContain('sizes: "192x192"');
    expect(viteConfig).toContain("/icons/icon-512.png");
    expect(viteConfig).toContain('sizes: "512x512"');
    const html = readFileSync(repoFile("../../index.html"), "utf8");
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="mobile-web-app-capable"');
  });
});
