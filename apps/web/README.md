# apps/web

React 19 + Vite + TypeScript + Tailwind 的 PWA 前端。

规划：

- `src/app/` — 路由、布局、Provider
- `src/features/` — catalog / player / lyrics / offline / contribution
- `src/components/` — 通用组件
- `src/lib/` — API client、Dexie、格式化、模糊匹配
- `src/sw.ts` — Service Worker（含离线音频 Range 切片）
- `functions/api/[[path]].ts` — Pages Functions，转接 `packages/api` 的 Hono 应用

详见 [设计规范](../../docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md)。
