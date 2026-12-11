import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// 路径先存为变量：Vite 会把 new URL("字面量", import.meta.url) 且指向 public/ 的静态写法
// 重写成 dev server 的 http URL，导致 fileURLToPath 在测试环境抛错。
const headersUrl = "../../public/_headers";
const text = readFileSync(fileURLToPath(new URL(headersUrl, import.meta.url)), "utf8");

describe("_headers 安全头", () => {
  it("覆盖全部路径并保留 spec §10 CSP 关键指令", () => {
    expect(text).toContain("/*");
    expect(text).toContain("Content-Security-Policy: default-src 'self'");
    expect(text).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(text).toContain("connect-src 'self' https://api.github.com https://challenges.cloudflare.com");
    expect(text).toContain("frame-src https://challenges.cloudflare.com");
    expect(text).toContain("img-src 'self' data:");
    // 离线缓存音频以 https://offline.local 虚拟源由 Service Worker 播放，media-src 必须放行该源
    expect(text).toContain("media-src 'self' https://offline.local");
    expect(text).toContain("object-src 'none'");
    expect(text).toContain("X-Content-Type-Options: nosniff");
    expect(text).toContain("Referrer-Policy: strict-origin-when-cross-origin");
  });
});
