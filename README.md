# NextTimePlayer

基于 [fddm](https://github.com/solar-42/fddm)（房东的猫乐队公共资料库）的 PWA 现场演出音频播放器。

免登录使用：同步资料库快照与增量、快速定位演出、浏览歌词歌单、从 B站 视频提取纯音频播放（支持字幕歌词），并可直接在网页内发起对资料库仓库的 PR 纠错与补充。

## 状态

设计阶段。完整设计规范见 [docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md](docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md)。

## 架构概览

- `apps/web` — React 19 + Vite + TS + Tailwind 的 PWA（Cloudflare Pages 部署，`functions/` 提供同源 `/api/*`）
- `packages/api` — Worker 侧逻辑：资料库镜像、B站 音频转流、GitHub OAuth 透传（Hono）
- `packages/sync` — 资料库同步引擎（快照/增量校验，fddm 发布协议 v3）
- `packages/shared` — zod schema 与共享类型
- `tests/e2e` — Playwright 端到端测试

## 资料与许可

- 本仓库代码采用 [Apache-2.0](LICENSE)。
- 演出元数据来自 fddm 公共资料库（CC BY 4.0），原始整理见腾讯文档《房东的猫演出现场记录等资料全集》（整理者：蛋黄猫、Ray）。
- B站 视频与字幕版权归原作者与平台所有；本应用仅个人流式收听与设备内离线缓存，不在服务端存储或再分发。
