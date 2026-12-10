# packages/api

Worker 侧核心逻辑（Hono），以 Cloudflare Pages Functions 形式同源部署：

- `/api/catalog/*` — fddm 发布资产镜像（latest / manifest / snapshot / delta，内容寻址边缘缓存）
- `/api/bili/*` — B站 解析、音频转流（Referer 注入 + Range 透传）、字幕代理
- `/api/gh/*` — GitHub OAuth Device Flow 端点透传

详见 [设计规范](../../docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md) 第 5、8 节。
