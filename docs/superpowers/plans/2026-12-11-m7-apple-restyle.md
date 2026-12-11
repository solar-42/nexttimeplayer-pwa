# NextTimePlayer M7 Apple 风格系统级重制 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 Apple HIG 将 NextTimePlayer 的全部界面系统级重制为 Apple 风格，手机竖版（TabBar + 大标题 + MiniPlayer）与桌面横版（侧边栏 + 标题行 + 840px 栅格）双形态落地，业务逻辑零改动。

**Architecture:** 以 `index.css` 的语义 token 与字阶为地基，新增自绘 SVG 图标与 `ui/` 原语层；`AppChrome` 用 `matchMedia("(min-width: 1024px)")` 条件渲染移动/桌面单一外壳（同一时刻只有一个 `nav[aria-label="主导航"]`）；页面通过 `PageHeader` 在桌面把标题行 portal 到内容列顶部、移动端渲染大标题或 NavBar；6 个页面与公共组件逐页换装，文案与可访问名保持不变。

**Tech Stack:** React 19 + react-router 7 + Tailwind CSS v4（`@theme` / `@utility`）+ vitest/Testing Library/jsdom + VitePWA injectManifest。无新增依赖。

**Spec:** `docs/superpowers/specs/2026-12-11-apple-restyle-design.md`（本计划逐节实现该规格；功能基准 `docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md` 不变）

## Global Constraints

- 不改任何业务逻辑与路由：播放器、同步、歌词、缓存、贡献/PR、Worker API、CSP `_headers` 全部保持；`/`、`/events`、`/events/:id`、`/player`、`/me/contributions`、`/settings` 不变。
- 不新增运行时依赖、UI 组件库、动效库、图标库；不写快照测试。
- 安全约束逐字有效：Cookie 仅随 `/api/bili/subtitles` 发往 B站 wbi/v2，绝不写入日志；`/api/bili/subtitle` 代理不得携带 Cookie；Cookie 只存本地 IndexedDB `settings.biliCookie`；字幕 src 主机白名单仅 `*.hdslb.com`；服务端 `no-store`、不持久化任何用户数据；GitHub 令牌/设备码/贡献正文绝不记录或归档；令牌存储键 `ntp.github.token` / `ntp.github.token.persist` 绝不记录或写入 IndexedDB。
- 禁止 `bg-accent text-white` 组合；实心按钮一律 `bg-accent-fill text-on-accent`，文本链接一律 `text-accent-text`，`text-accent` 只留给图标/装饰。
- 保留既有文案与可访问名（测试基线）：`搜索演出`、`按城市筛选`、`按类型筛选`、`拖动进度`、`上一首/播放/暂停/下一首`、`暂不安装`、`字幕轨`、`删除该场缓存`、`歌词页保持屏幕常亮`、`仅在 Wi-Fi 下自动缓存`、`跳到主要内容`、`主导航`、`缓冲中…`、`正在加载资料库…`、`正在加载演出详情…`、`离线模式`、`还没有贡献记录`、`已发布/进行中/已关闭/已合并 · 等待发布`、`播放整场`、`整场缓存`、`重试获取字幕`、`刷新字幕`、`在 B站 看原视频`。
- 同一时刻只渲染一套导航（移动 TabBar 或桌面侧边栏二选一，不得 CSS 双渲染）；`main#main-content[tabindex=-1]` 与跳转链接必须保留。
- 门禁：`pnpm lint && pnpm typecheck && pnpm test && pnpm build:web` 全绿；既有 314 测试是回归底线，功能断言不改，仅允许同步选择器/类名断言（见各任务）。
- 未经用户明确批准，绝不推送或合并到共享分支（每次实例都需要新批准）。

---

## File Structure

**新增**

- `apps/web/src/app/useIsDesktop.ts` — `matchMedia` 订阅 hook（`useSyncExternalStore`）。
- `apps/web/src/app/AppChrome.tsx` — 双外壳、跳转链接、横幅栈、main、MiniPlayer、TabBar 的唯一装配点。
- `apps/web/src/components/DesktopSidebar.tsx` — 240px 侧边栏。
- `apps/web/src/components/MobileTabBar.tsx` — 49px + 安全区 TabBar。
- `apps/web/src/components/PageHeader.tsx` — 桌面标题行（portal）/ 移动大标题 / 移动 NavBar 三态。
- `apps/web/src/components/NavBar.tsx` — 移动二级页材质导航条。
- `apps/web/src/components/EventRow.tsx` — 组内事件行（取代 EventCard）。
- `apps/web/src/components/icons.tsx` — 17 枚线性 SVG + 猫剪影。
- `apps/web/src/components/ui/Button.tsx`、`Switch.tsx`、`InsetGroup.tsx`、`ListRow.tsx`、`Badge.tsx`、`Banner.tsx`、`SearchField.tsx`、`SelectField.tsx`。
- `apps/web/src/__tests__/designTokens.test.ts`、`icons.test.tsx`、`uiPrimitives.test.tsx`、`eventRow.test.tsx`、`appChrome.test.tsx`、`filterBar.test.tsx`。
- `apps/web/public/icons/nexttime-icon.svg`、`maskable-192.png`、`maskable-512.png`（PNG 由母版生成，见 Task 13）。

**修改**

- `apps/web/src/index.css`（整体替换）、`src/lib/theme.ts`（THEME_COLORS）、`apps/web/index.html`（viewport-fit + theme-color）。
- `apps/web/src/app/App.tsx`（Shell → AppChrome）。
- `apps/web/src/components/MiniPlayer.tsx`（重写）、`EmptyState.tsx`、`Skeleton.tsx`、`OfflineBanner.tsx`、`InstallBanner.tsx`、`UpdateBanner.tsx`、`FilterBar.tsx`、`YearTimeline.tsx`、`SetlistPanel.tsx`、`LinkList.tsx`、`LyricsPanel.tsx`（局部）、`EventTracks.tsx`（局部）、`ContributionPanel.tsx`（局部）、`Shell.tsx`（删除）、`EventCard.tsx`（删除）。
- `apps/web/src/routes/HomePage.tsx`、`EventsPage.tsx`、`EventDetailPage.tsx`、`PlayerPage.tsx`、`ContributionsPage.tsx`、`SettingsPage.tsx`。
- `apps/web/vite.config.ts`（manifest icons）、`apps/web/src/__tests__/theme.test.ts`、`manifestIcons.test.ts`、`shellA11y.test.tsx`、`app.smoke.test.tsx`、`settingsPage.test.tsx`、`contributionsPage.test.tsx`。

**删除**

- `apps/web/src/components/Shell.tsx`（Task 5）、`apps/web/src/components/EventCard.tsx`（Task 7）。

---

### Task 1: 设计 Tokens、字阶与主题色

**Files:**
- Modify: `apps/web/src/index.css`（整文件替换）
- Modify: `apps/web/src/lib/theme.ts:7-10`
- Modify: `apps/web/index.html:5-7`
- Test: `apps/web/src/__tests__/theme.test.ts`（改断言值，新增 meta 初值）
- Test: `apps/web/src/__tests__/designTokens.test.ts`（新建）

**Interfaces:**
- Consumes: 无（首个任务）。
- Produces: CSS 变量 `--ntp-{bg,surface,fill,ink,ink-2,ink-3,line,accent,accent-text,accent-fill,on-accent,danger,success,info,bar}`；Tailwind 颜色类 `bg-bg/surface/fill/accent/accent-fill/bar/danger/success/info`、`text-ink/ink-2/ink-3/accent/accent-text/on-accent/danger/success/info`；字阶类 `text-large-title/title2/headline/body/callout/subhead/footnote/caption/caption2`；工具类 `hairline-t/b/r`、`material-bar`、`pressable`、`fade-in`、`rise-in`、`player-enter`、`tabular`；`THEME_COLORS = { light: "#F2F2F7", dark: "#000000" }`。

- [ ] **Step 1: 写失败测试**

新建 `apps/web/src/__tests__/designTokens.test.ts`：

```ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../index.css", import.meta.url)), "utf8");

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
    expect(css).not.toContain("font-serif-cn");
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
    for (const value of ["#000000", "#1C1C1E", "#FF9F0A", "rgba(84, 84, 88, 0.65)"]) {
      expect(css.split(value).length - 1).toBeGreaterThanOrEqual(2);
    }
  });
});
```

更新 `apps/web/src/__tests__/theme.test.ts`：`beforeEach` 中的两份 meta 改为 `#F2F2F7` / `#000000`；把断言里的 `["#0b0b0f", "#0b0b0f"]` 全部替换为 `["#000000", "#000000"]`，`["#faf8f5", "#faf8f5"]` 替换为 `["#F2F2F7", "#F2F2F7"]`（共 4 处，含 `handleSystemThemeChange` 用例）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/designTokens.test.ts src/__tests__/theme.test.ts`
Expected: FAIL —— designTokens 子串缺失、theme 断言仍拿到旧色值。

- [ ] **Step 3: 重写 `index.css`**

```css
@import "tailwindcss";

@theme inline {
  --color-bg: var(--ntp-bg);
  --color-surface: var(--ntp-surface);
  --color-fill: var(--ntp-fill);
  --color-ink: var(--ntp-ink);
  --color-ink-2: var(--ntp-ink-2);
  --color-ink-3: var(--ntp-ink-3);
  --color-line: var(--ntp-line);
  --color-accent: var(--ntp-accent);
  --color-accent-text: var(--ntp-accent-text);
  --color-accent-fill: var(--ntp-accent-fill);
  --color-on-accent: var(--ntp-on-accent);
  --color-danger: var(--ntp-danger);
  --color-success: var(--ntp-success);
  --color-info: var(--ntp-info);
  --color-bar: var(--ntp-bar);

  --text-large-title: 2rem;
  --text-large-title--line-height: 2.5625rem;
  --text-large-title--font-weight: 700;
  --text-title2: 1.375rem;
  --text-title2--line-height: 1.75rem;
  --text-title2--font-weight: 700;
  --text-headline: 1.0625rem;
  --text-headline--line-height: 1.375rem;
  --text-headline--font-weight: 600;
  --text-body: 1.0625rem;
  --text-body--line-height: 1.375rem;
  --text-callout: 1rem;
  --text-callout--line-height: 1.3125rem;
  --text-subhead: 0.9375rem;
  --text-subhead--line-height: 1.25rem;
  --text-footnote: 0.8125rem;
  --text-footnote--line-height: 1.125rem;
  --text-caption: 0.75rem;
  --text-caption--line-height: 1rem;
  --text-caption2: 0.6875rem;
  --text-caption2--line-height: 0.8125rem;
}

:root {
  color-scheme: light;
  --ntp-bg: #F2F2F7;
  --ntp-surface: #FFFFFF;
  --ntp-fill: rgba(118, 118, 128, 0.12);
  --ntp-ink: #000000;
  --ntp-ink-2: rgba(60, 60, 67, 0.6);
  --ntp-ink-3: rgba(60, 60, 67, 0.3);
  --ntp-line: rgba(60, 60, 67, 0.29);
  --ntp-accent: #FF9500;
  --ntp-accent-text: #A35400;
  --ntp-accent-fill: #A35400;
  --ntp-on-accent: #FFFFFF;
  --ntp-danger: #FF3B30;
  --ntp-success: #34C759;
  --ntp-info: #007AFF;
  --ntp-bar: rgba(242, 242, 247, 0.72);
}

/* 深色 tokens 在「系统深色」与「强制深色」两种条件下生效，故需要两块相同声明 */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --ntp-bg: #000000;
    --ntp-surface: #1C1C1E;
    --ntp-fill: rgba(118, 118, 128, 0.24);
    --ntp-ink: #FFFFFF;
    --ntp-ink-2: rgba(235, 235, 245, 0.6);
    --ntp-ink-3: rgba(235, 235, 245, 0.3);
    --ntp-line: rgba(84, 84, 88, 0.65);
    --ntp-accent: #FF9F0A;
    --ntp-accent-text: #FF9F0A;
    --ntp-accent-fill: #FF9F0A;
    --ntp-on-accent: #1C1917;
    --ntp-danger: #FF453A;
    --ntp-success: #30D158;
    --ntp-info: #0A84FF;
    --ntp-bar: rgba(0, 0, 0, 0.72);
  }
}

:root[data-theme="dark"] {
  color-scheme: dark;
  --ntp-bg: #000000;
  --ntp-surface: #1C1C1E;
  --ntp-fill: rgba(118, 118, 128, 0.24);
  --ntp-ink: #FFFFFF;
  --ntp-ink-2: rgba(235, 235, 245, 0.6);
  --ntp-ink-3: rgba(235, 235, 245, 0.3);
  --ntp-line: rgba(84, 84, 88, 0.65);
  --ntp-accent: #FF9F0A;
  --ntp-accent-text: #FF9F0A;
  --ntp-accent-fill: #FF9F0A;
  --ntp-on-accent: #1C1917;
  --ntp-danger: #FF453A;
  --ntp-success: #30D158;
  --ntp-info: #0A84FF;
  --ntp-bar: rgba(0, 0, 0, 0.72);
}

body {
  @apply bg-bg text-ink;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display",
    "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
  font-size: 1.0625rem;
  line-height: 1.375;
  -webkit-font-smoothing: antialiased;
}

:focus-visible {
  outline: 2px solid var(--ntp-accent-text);
  outline-offset: 2px;
}

@utility hairline-t {
  border-top: 1px solid var(--ntp-line);
  @media (min-resolution: 2dppx) {
    border-top-width: 0.5px;
  }
}

@utility hairline-b {
  border-bottom: 1px solid var(--ntp-line);
  @media (min-resolution: 2dppx) {
    border-bottom-width: 0.5px;
  }
}

@utility hairline-r {
  border-right: 1px solid var(--ntp-line);
  @media (min-resolution: 2dppx) {
    border-right-width: 0.5px;
  }
}

@utility material-bar {
  background: var(--ntp-bar);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    background: var(--ntp-surface);
  }
}

@utility pressable {
  transition: transform 100ms ease-out, opacity 100ms ease-out;
  &:active {
    transform: scale(0.97);
    opacity: 0.9;
  }
}

@utility fade-in {
  animation: ntp-fade-in 150ms ease-out;
}

@utility rise-in {
  animation: ntp-rise-in 250ms ease-out;
}

@utility player-enter {
  animation: ntp-player-enter 350ms cubic-bezier(0.32, 0.72, 0, 1);
}

@utility tabular {
  font-variant-numeric: tabular-nums;
}

@keyframes ntp-fade-in {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes ntp-rise-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}

@keyframes ntp-player-enter {
  from { opacity: 0; transform: translateY(100%); }
  to { opacity: 1; transform: none; }
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

注意：`env(safe-area-inset-bottom)` 由 Task 5 的组件内联样式使用（MiniPlayer/TabBar/AppChrome），不在 CSS 里写死。

- [ ] **Step 4: 更新 `theme.ts` 与 `index.html`**

`apps/web/src/lib/theme.ts` 第 7-10 行：

```ts
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: "#F2F2F7",
  dark: "#000000",
};
```

`apps/web/index.html` 第 5-7 行：

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#F2F2F7" />
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000" />
```

- [ ] **Step 5: 跑测试确认通过**

Run: `pnpm --filter web exec vitest run src/__tests__/designTokens.test.ts src/__tests__/theme.test.ts`
Expected: PASS（theme.test 其余用例不变）。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/index.css apps/web/src/lib/theme.ts apps/web/index.html apps/web/src/__tests__/designTokens.test.ts apps/web/src/__tests__/theme.test.ts
git commit -m "feat(web): 落地 M7 Apple 语义 tokens 与字阶"
```

---

### Task 2: 图标系统 `icons.tsx`

**Files:**
- Create: `apps/web/src/components/icons.tsx`
- Test: `apps/web/src/__tests__/icons.test.tsx`

**Interfaces:**
- Consumes: Task 1 的颜色类（图标用 `currentColor`，无直接依赖）。
- Produces: `IconProps { size?: number; className?: string }`；导出的组件：`House`、`MusicNoteList`、`HandRaised`、`Gearshape`、`Magnifyingglass`、`ChevronLeft`、`ChevronRight`、`Play`、`Pause`、`BackwardEnd`、`ForwardEnd`、`SpeakerWave`、`ArrowUpRight`、`XmarkCircle`、`WifiSlash`、`Sync`、`Trash`、`CatMark`。全部 `aria-hidden="true" focusable="false"`。

- [ ] **Step 1: 写失败测试**

新建 `apps/web/src/__tests__/icons.test.tsx`：

```tsx
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  ArrowUpRight,
  BackwardEnd,
  CatMark,
  ChevronLeft,
  ChevronRight,
  ForwardEnd,
  Gearshape,
  HandRaised,
  House,
  Magnifyingglass,
  MusicNoteList,
  Pause,
  Play,
  SpeakerWave,
  Sync,
  Trash,
  WifiSlash,
  XmarkCircle,
} from "../components/icons";

const ICONS = [
  House,
  MusicNoteList,
  HandRaised,
  Gearshape,
  Magnifyingglass,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  BackwardEnd,
  ForwardEnd,
  SpeakerWave,
  ArrowUpRight,
  XmarkCircle,
  WifiSlash,
  Sync,
  Trash,
];

describe("icons", () => {
  it("renders 17 decorative 24-grid icons", () => {
    const { container } = render(
      <div>
        {ICONS.map((Icon, index) => (
          <Icon key={index} />
        ))}
      </div>,
    );
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(17);
    for (const svg of svgs) {
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg).toHaveAttribute("focusable", "false");
      expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
    }
  });

  it("renders the brand cat mark with currentColor fill", () => {
    const { container } = render(<CatMark size={16} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("viewBox", "0 0 1024 1024");
    expect(svg).toHaveAttribute("fill", "currentColor");
    expect(svg).toHaveAttribute("width", "16");
    expect(svg).toHaveAttribute("aria-hidden", "true");
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/icons.test.tsx`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 新建 `icons.tsx`**

```tsx
import type { ReactNode } from "react";

export interface IconProps {
  size?: number;
  className?: string;
}

function StrokeIcon({
  size = 24,
  className,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

function FillIcon({
  size = 24,
  className,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="none"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {children}
    </svg>
  );
}

export function House(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.5 11 12 4.4l7.5 6.6" />
      <path d="M6.4 9.8V19.7h4.3v-5.3h2.6v5.3h4.3V9.8" />
    </StrokeIcon>
  );
}

export function MusicNoteList(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20" />
      <circle cx="5.5" cy="6.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="5.5" cy="17.5" r="1.1" fill="currentColor" stroke="none" />
    </StrokeIcon>
  );
}

export function HandRaised(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.2 12.2V6.6a1.5 1.5 0 0 1 3 0v4.2" />
      <path d="M12.2 10.8V4.8a1.5 1.5 0 0 1 3 0v6" />
      <path d="M15.2 10.8V6.4a1.5 1.5 0 0 1 3 0v6.8" />
      <path d="M18.2 10.6V9.2a1.4 1.4 0 0 1 2.8 0V14c0 3.6-2.8 6-6.2 6-2.2 0-3.8-1-5.2-3L6.2 12a1.4 1.4 0 0 1 2.3-1.6l.7.9" />
    </StrokeIcon>
  );
}

export function Gearshape(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7" />
    </StrokeIcon>
  );
}

export function Magnifyingglass(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M15.8 15.8 20.5 20.5" />
    </StrokeIcon>
  );
}

export function ChevronLeft(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M14.7 5.8 8.5 12l6.2 6.2" />
    </StrokeIcon>
  );
}

export function ChevronRight(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M9.3 5.8 15.5 12l-6.2 6.2" />
    </StrokeIcon>
  );
}

export function Play(props: IconProps) {
  return (
    <FillIcon {...props}>
      <path d="M8.5 5.8v12.4L19 12z" />
    </FillIcon>
  );
}

export function Pause(props: IconProps) {
  return (
    <FillIcon {...props}>
      <rect x="7" y="5.5" width="3.4" height="13" rx="1" />
      <rect x="13.6" y="5.5" width="3.4" height="13" rx="1" />
    </FillIcon>
  );
}

export function BackwardEnd(props: IconProps) {
  return (
    <FillIcon {...props}>
      <rect x="5" y="5" width="2.4" height="14" rx="1" />
      <path d="M20 5.5v13L8.8 12z" />
    </FillIcon>
  );
}

export function ForwardEnd(props: IconProps) {
  return (
    <FillIcon {...props}>
      <rect x="16.6" y="5" width="2.4" height="14" rx="1" />
      <path d="M4 5.5v13L15.2 12z" />
    </FillIcon>
  );
}

export function SpeakerWave(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.5 9.6v4.8h3l4.4 3.5V6.1L7.5 9.6z" />
      <path d="M15.4 9.2a4 4 0 0 1 0 5.6" />
      <path d="M17.7 7a7.4 7.4 0 0 1 0 10" />
    </StrokeIcon>
  );
}

export function ArrowUpRight(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M7 17 17 7" />
      <path d="M9.3 7H17v7.7" />
    </StrokeIcon>
  );
}

export function XmarkCircle(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" />
    </StrokeIcon>
  );
}

export function WifiSlash(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M3.5 3.5l17 17" />
      <path d="M5.2 9.8a12.2 12.2 0 0 1 3.4-2" />
      <path d="M8.9 13.2a7.6 7.6 0 0 1 3-1.5" />
      <circle cx="12" cy="17.4" r="0.7" fill="currentColor" stroke="none" />
      <path d="M15.5 7.6a12.2 12.2 0 0 1 3.3 2.2" />
      <path d="M15.7 11.6a7.6 7.6 0 0 1 2.6 1.6" />
    </StrokeIcon>
  );
}

export function Sync(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M19.5 12a7.5 7.5 0 0 1-13 5.1" />
      <path d="M4.5 12a7.5 7.5 0 0 1 13-5.1" />
      <path d="M17.5 3.8v3.3h-3.3" />
      <path d="M6.5 20.2v-3.3h3.3" />
    </StrokeIcon>
  );
}

export function Trash(props: IconProps) {
  return (
    <StrokeIcon {...props}>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.2h5V7" />
      <path d="M6.6 7l.9 12h9l.9-12" />
      <path d="M10.2 10.5V16M13.8 10.5V16" />
    </StrokeIcon>
  );
}

export function CatMark({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d="M 396 145 C 412 158 428 183 438 202 C 455 203 470 206 485 211 C 503 195 525 183 544 179 C 547 202 546 228 538 250 C 542 267 553 286 562 300 C 570 313 566 326 557 337 C 543 356 522 368 497 376 C 475 383 453 392 453 406 C 453 422 490 439 520 451 C 575 479 609 516 633 561 C 654 603 653 644 633 677 C 616 706 593 724 565 738 C 627 722 686 691 724 647 C 758 608 772 563 765 519 C 758 468 745 428 709 401 C 684 383 655 375 644 360 C 634 347 635 333 645 324 C 655 315 668 314 682 317 C 725 325 763 353 792 391 C 822 431 837 477 835 530 C 834 597 813 657 772 705 C 720 766 641 811 558 823 C 488 834 424 824 366 799 C 309 771 265 725 241 669 C 216 614 200 554 204 505 C 208 453 229 411 263 372 C 285 342 299 314 315 284 C 329 260 343 235 350 211 C 360 179 379 155 392 145 C 393 144 395 144 396 145 Z" />
    </svg>
  );
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web exec vitest run src/__tests__/icons.test.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/components/icons.tsx apps/web/src/__tests__/icons.test.tsx
git commit -m "feat(web): 新增 M7 自绘 SVG 图标系统"
```

---

### Task 3: UI 原语（Button / Switch / InsetGroup / ListRow / Badge / Banner / SearchField / SelectField）

**Files:**
- Create: `apps/web/src/components/ui/Button.tsx`、`Switch.tsx`、`InsetGroup.tsx`、`ListRow.tsx`、`Badge.tsx`、`Banner.tsx`、`SearchField.tsx`、`SelectField.tsx`
- Test: `apps/web/src/__tests__/uiPrimitives.test.tsx`

**Interfaces:**
- Consumes: Task 1 的颜色/字阶类；Task 2 的 `Magnifyingglass`、`XmarkCircle`、`ChevronRight`。
- Produces:
  - `Button({ variant?: "filled"|"tinted"|"plain"|"destructive"; size?: "default"|"compact" } & ButtonHTMLAttributes<HTMLButtonElement>)`
  - `Switch({ checked: boolean; onChange: (checked: boolean) => void; "aria-label": string; disabled?: boolean })`
  - `InsetGroup({ title?: string; children: ReactNode; className?: string })`
  - `ListRow({ title: ReactNode; subtitle?: ReactNode; leading?: ReactNode; trailing?: ReactNode; className?: string })`
  - `Badge({ tone?: "info"|"success"|"danger"|"neutral"; children: ReactNode })`（根节点带 `data-tone`）
  - `Banner({ icon?: ReactNode; children: ReactNode; actions?: ReactNode; role?: "status"|"alert"; className?: string })`
  - `SearchField({ value: string; onChange: (value: string) => void; placeholder?: string })`（`aria-label="搜索演出"`）
  - `SelectField({ label: string; value: string; onChange: (value: string) => void; children: ReactNode })`（`<select aria-label={label}>`）

- [ ] **Step 1: 写失败测试**

新建 `apps/web/src/__tests__/uiPrimitives.test.tsx`：

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Badge } from "../components/ui/Badge";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
import { ListRow } from "../components/ui/ListRow";
import { SearchField } from "../components/ui/SearchField";
import { SelectField } from "../components/ui/SelectField";
import { Switch } from "../components/ui/Switch";

describe("Button", () => {
  it("maps the four variants to accent-fill / tint / plain / danger", () => {
    render(
      <>
        <Button variant="filled">安装</Button>
        <Button variant="tinted">清理</Button>
        <Button variant="plain">稍后</Button>
        <Button variant="destructive">清除</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "安装" }).className).toContain("bg-accent-fill");
    expect(screen.getByRole("button", { name: "安装" }).className).toContain("text-on-accent");
    expect(screen.getByRole("button", { name: "清理" }).className).toContain("text-accent-text");
    expect(screen.getByRole("button", { name: "稍后" }).className).toContain("text-accent-text");
    expect(screen.getByRole("button", { name: "清除" }).className).toContain("bg-danger");
    expect(screen.getByRole("button", { name: "安装" }).className).not.toContain("bg-accent text-white");
  });

  it("keeps the 44px default and the 36px compact size", () => {
    render(
      <>
        <Button>默认</Button>
        <Button size="compact">紧凑</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "默认" }).className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "紧凑" }).className).toContain("min-h-9");
  });
});

describe("Switch", () => {
  it("exposes role=switch and toggles on click", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Switch checked={false} onChange={onChange} aria-label="仅在 Wi-Fi 下自动缓存" />);
    const control = screen.getByRole("switch", { name: "仅在 Wi-Fi 下自动缓存" });
    expect(control).toHaveAttribute("aria-checked", "false");
    expect(control.className).toContain("h-11");
    await userEvent.click(control);
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(<Switch checked onChange={onChange} aria-label="仅在 Wi-Fi 下自动缓存" />);
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});

describe("InsetGroup / ListRow", () => {
  it("renders an optional footnote header and hairline separators between rows", () => {
    render(
      <InsetGroup title="最近演出">
        <ListRow title="第一行" subtitle="副标题" />
        <ListRow title="第二行" />
      </InsetGroup>,
    );
    expect(screen.getByRole("heading", { name: "最近演出" }).className).toContain("text-footnote");
    expect(screen.getByText("第一行").className).toContain("truncate");
    expect(screen.getByText("副标题").className).toContain("text-footnote");
    const group = screen.getByRole("heading", { name: "最近演出" }).parentElement?.querySelector("div");
    expect(group?.className).toContain("[&>*+*]:hairline-t");
  });
});

describe("Badge", () => {
  it("renders a caption pill with a tone marker and visible text", () => {
    render(
      <>
        <Badge tone="info">进行中</Badge>
        <Badge>已发布</Badge>
      </>,
    );
    const info = screen.getByText("进行中").closest("[data-tone]");
    expect(info).toHaveAttribute("data-tone", "info");
    expect(screen.getByText("已发布").closest("[data-tone]")).toHaveAttribute("data-tone", "neutral");
  });
});

describe("Banner", () => {
  it("passes the role through and renders actions", () => {
    render(
      <Banner role="status" icon={<span data-testid="banner-icon" />} actions={<Button variant="filled">安装</Button>}>
        安装到桌面，离线也能听现场录音
      </Banner>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("安装到桌面");
    expect(screen.getByRole("button", { name: "安装" })).toBeInTheDocument();
    expect(screen.getByTestId("banner-icon")).toBeInTheDocument();
  });
});

describe("SearchField", () => {
  function Harness() {
    const [value, setValue] = useState("");
    return <SearchField value={value} onChange={setValue} />;
  }

  it("keeps the 搜索演出 accessible name and clears on demand", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText("搜索演出");
    await user.type(input, "秋酿");
    expect(input).toHaveValue("秋酿");
    await user.click(screen.getByRole("button", { name: "清除搜索" }));
    expect(input).toHaveValue("");
  });
});

describe("SelectField", () => {
  it("keeps the native select with its accessible label", async () => {
    const onChange = vi.fn();
    render(
      <SelectField label="按城市筛选" value="" onChange={onChange}>
        <option value="">全部城市</option>
        <option value="长春">长春</option>
      </SelectField>,
    );
    await userEvent.selectOptions(screen.getByLabelText("按城市筛选"), "长春");
    expect(onChange).toHaveBeenCalledWith("长春");
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/uiPrimitives.test.tsx`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 新建 8 个原语组件**

`apps/web/src/components/ui/Button.tsx`：

```tsx
import type { ButtonHTMLAttributes, ReactNode } from "react";

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-[10px] font-semibold transition-transform duration-100 ease-out active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100";

const VARIANTS = {
  filled: "bg-accent-fill text-on-accent",
  tinted: "bg-accent/[0.12] text-accent-text",
  plain: "text-accent-text",
  destructive: "bg-danger text-white",
} as const;

const SIZES = {
  default: "min-h-11 px-4 text-headline",
  compact: "min-h-9 px-3 text-subhead",
} as const;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  children: ReactNode;
}

export function Button({
  variant = "plain",
  size = "default",
  className = "",
  type = "button",
  children,
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={`${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${className}`} {...rest}>
      {children}
    </button>
  );
}
```

`apps/web/src/components/ui/Switch.tsx`：

```tsx
export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  "aria-label": string;
  disabled?: boolean;
}

export function Switch({ checked, onChange, "aria-label": ariaLabel, disabled = false }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-11 w-[59px] shrink-0 items-center justify-center disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex h-[31px] w-[51px] items-center rounded-full transition-colors duration-200 ease-out ${
          checked ? "bg-accent" : "bg-fill"
        }`}
      >
        <span
          className={`inline-block h-[27px] w-[27px] rounded-full bg-white shadow transition-transform duration-200 ease-out ${
            checked ? "translate-x-[22px]" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}
```

`apps/web/src/components/ui/InsetGroup.tsx`：

```tsx
import type { ReactNode } from "react";

export function InsetGroup({
  title,
  children,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      {title !== undefined ? (
        <h2 className="mb-2 px-4 text-footnote text-ink-2">{title}</h2>
      ) : null}
      <div className="overflow-hidden rounded-xl bg-surface [&>*+*]:hairline-t">{children}</div>
    </section>
  );
}
```

`apps/web/src/components/ui/ListRow.tsx`：

```tsx
import type { ReactNode } from "react";

export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  className = "",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex min-h-11 items-center gap-3 px-4 py-2.5 ${className}`}>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="truncate text-headline text-ink">{title}</div>
        {subtitle !== undefined ? (
          <div className="mt-0.5 truncate text-footnote text-ink-2">{subtitle}</div>
        ) : null}
      </div>
      {trailing}
    </div>
  );
}
```

`apps/web/src/components/ui/Badge.tsx`：

```tsx
import type { ReactNode } from "react";

const TONES = {
  info: "bg-info",
  success: "bg-success",
  danger: "bg-danger",
  neutral: "bg-ink-3",
} as const;

export type BadgeTone = keyof typeof TONES;

export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      data-tone={tone}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-fill px-2 py-0.5 text-caption font-medium text-ink"
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${TONES[tone]}`} />
      {children}
    </span>
  );
}
```

`apps/web/src/components/ui/Banner.tsx`：

```tsx
import type { ReactNode } from "react";

export function Banner({
  icon,
  children,
  actions,
  role,
  className = "",
}: {
  icon?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  role?: "status" | "alert";
  className?: string;
}) {
  return (
    <div role={role} className={`flex items-center gap-3 rounded-xl bg-surface px-4 py-2.5 ${className}`}>
      {icon !== undefined ? (
        <span aria-hidden="true" className="flex shrink-0 text-accent">
          {icon}
        </span>
      ) : null}
      <div className="min-w-0 flex-1 text-subhead text-ink">{children}</div>
      {actions !== undefined ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}
```

`apps/web/src/components/ui/SearchField.tsx`：

```tsx
import { useRef, useState } from "react";
import { Magnifyingglass, XmarkCircle } from "../icons";

export function SearchField({
  value,
  onChange,
  placeholder = "搜索演出、城市、场馆、歌名…",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  return (
    <div className="flex min-h-11 items-center">
      <div className="flex h-9 w-full items-center rounded-[10px] bg-fill px-2.5">
        <Magnifyingglass size={17} className="shrink-0 text-ink-2" />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(event) => onChange(event.currentTarget.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          aria-label="搜索演出"
          className="h-9 w-full min-w-0 bg-transparent px-2 text-callout text-ink placeholder:text-ink-2 focus:outline-none"
        />
        {focused && value !== "" ? (
          <button
            type="button"
            aria-label="清除搜索"
            onClick={() => {
              onChange("");
              inputRef.current?.focus();
            }}
            className="flex h-9 w-9 shrink-0 items-center justify-center text-ink-2"
          >
            <XmarkCircle size={17} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
```

`apps/web/src/components/ui/SelectField.tsx`：

```tsx
import type { ReactNode } from "react";
import { ChevronRight } from "../icons";

export function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="relative flex min-h-11 items-center">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className="appearance-none bg-transparent py-2 pr-6 text-right text-body text-ink focus:outline-none"
      >
        {children}
      </select>
      <ChevronRight size={15} className="pointer-events-none absolute right-1 rotate-90 text-ink-3" />
    </label>
  );
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter web exec vitest run src/__tests__/uiPrimitives.test.tsx`
Expected: PASS。（键盘用例中 `fireEvent.keyDown(Enter)` 后必须再 `fireEvent.click`，因为 jsdom 不替原生 button 模拟 Enter→click；这验证的是原生 button 语义，不是自定义键盘逻辑。）

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/components/ui apps/web/src/__tests__/uiPrimitives.test.tsx
git commit -m "feat(web): 新增 M7 UI 原语组件"
```

---

### Task 4: EmptyState 与 Skeleton 换装

**Files:**
- Modify: `apps/web/src/components/EmptyState.tsx`
- Modify: `apps/web/src/components/Skeleton.tsx`
- Test: `apps/web/src/__tests__/emptyStateSkeleton.test.tsx`（新建）

**Interfaces:**
- Consumes: Task 2 `MusicNoteList`；Task 1 字阶类。
- Produces: `EmptyState({ title, hint? })` 无描边、64px 灰图标；`Skeleton({ className? })`；`EventListSkeleton({ rows? })` 行形状 = 40px 封面块 + 两条文字条，仍含 `role="status"` 与 `sr-only` 文案「正在加载资料库…」。

- [ ] **Step 1: 写失败测试**

新建 `apps/web/src/__tests__/emptyStateSkeleton.test.tsx`：

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "../components/EmptyState";
import { EventListSkeleton } from "../components/Skeleton";

describe("M7 empty and skeleton states", () => {
  it("renders the empty state without a bordered card", () => {
    const { container } = render(<EmptyState title="没有匹配的演出" hint="换个关键词试试" />);
    expect(screen.getByText("没有匹配的演出")).toBeInTheDocument();
    expect(screen.getByText("换个关键词试试").className).toContain("text-subhead");
    const icon = container.querySelector("svg");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(container.firstElementChild?.className ?? "").not.toContain("border");
  });

  it("keeps the loading status and row-shaped placeholders", () => {
    const { container } = render(<EventListSkeleton rows={2} />);
    expect(screen.getByRole("status")).toHaveTextContent("正在加载资料库…");
    expect(container.querySelectorAll(".rounded-xl.bg-surface").length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/emptyStateSkeleton.test.tsx`
Expected: FAIL —— 旧 EmptyState 带 `border`、无图标。

- [ ] **Step 3: 实现**

`apps/web/src/components/EmptyState.tsx`：

```tsx
import { MusicNoteList } from "./icons";

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <MusicNoteList size={64} className="text-ink-3" />
      <p className="text-headline text-ink">{title}</p>
      {hint !== undefined ? <p className="max-w-sm text-subhead text-ink-2">{hint}</p> : null}
    </div>
  );
}
```

`apps/web/src/components/Skeleton.tsx`：

```tsx
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-fill ${className}`} />;
}

export function EventListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" className="space-y-2">
      <span className="sr-only">正在加载资料库…</span>
      <div className="overflow-hidden rounded-xl bg-surface [&>*+*]:hairline-t">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="h-10 w-10 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 跑测试并回归受影响用例**

Run: `pnpm --filter web exec vitest run src/__tests__/emptyStateSkeleton.test.tsx src/__tests__/loadingStates.test.tsx src/__tests__/homeOffline.test.tsx`
Expected: PASS（旧测试只查文案与 role）。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/components/EmptyState.tsx apps/web/src/components/Skeleton.tsx apps/web/src/__tests__/emptyStateSkeleton.test.tsx
git commit -m "feat(web): 空态与骨架屏换装 Apple 样式"
```

---

### Task 5: 响应式外壳 AppChrome + TabBar + 侧边栏 + PageHeader/NavBar + MiniPlayer

**Files:**
- Create: `apps/web/src/app/useIsDesktop.ts`、`apps/web/src/app/AppChrome.tsx`、`apps/web/src/components/MobileTabBar.tsx`、`apps/web/src/components/DesktopSidebar.tsx`、`apps/web/src/components/NavBar.tsx`、`apps/web/src/components/PageHeader.tsx`
- Modify: `apps/web/src/app/App.tsx`（Shell → AppChrome）
- Rewrite: `apps/web/src/components/MiniPlayer.tsx`
- Delete: `apps/web/src/components/Shell.tsx`
- Test: `apps/web/src/__tests__/appChrome.test.tsx`（新建）；Modify: `apps/web/src/__tests__/shellA11y.test.tsx`、`apps/web/src/__tests__/app.smoke.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `material-bar/hairline-*`；Task 2 图标；Task 3 `Button`；既有 `OfflineBanner/InstallBanner/UpdateBanner`、`useCatalogStore`、`usePlayerStore`、`coverColors`、`setlistMatchLabel`。
- Produces: `useIsDesktop(): boolean`；`AppChrome({ children })`；`PageHeader({ title, back?, actions? })`（桌面 portal 到 `#page-header-slot`，缺省回退内联）；`NavBar({ back: { to, label }, title?, actions? })`；`MobileTabBar()`；`DesktopSidebar()`；`MiniPlayer()`（root `data-testid="mini-player"`，移动端 `bottom: calc(49px + env(safe-area-inset-bottom))`，桌面 `bottom: 0` 且 `left: 240px`）。

- [ ] **Step 1: 写失败测试**

新建 `apps/web/src/__tests__/appChrome.test.tsx`：

```tsx
import type { Track } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { usePlayerStore } from "../lib/playerStore";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

const track: Track = {
  trackKey: "BV1Md4y1T7VW:111",
  bvid: "BV1Md4y1T7VW",
  cid: "111",
  page: 1,
  title: "秋酿 (Live)",
  durationSeconds: 300,
  eventId: "11111111-1111-4111-8111-111111111111",
  sourceIndex: 0,
  sourceLabel: "长春站全场",
  sourceUrl: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
  setlistMatch: null,
};

function stubViewport(desktop: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(min-width: 1024px)" ? desktop : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  usePlayerStore.setState({
    eventId: track.eventId,
    eventTitle: "长春站巡演",
    queue: [track],
    currentIndex: 0,
    playing: false,
    loading: false,
    position: 30,
    duration: 300,
    buffered: 0,
    error: null,
  });
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("AppChrome 响应式外壳", () => {
  it("renders only the mobile tab bar below 1024px", async () => {
    stubViewport(false);
    renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "主导航" });
    expect(nav).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "侧边栏" })).toBeNull();
    expect(screen.getByTestId("mobile-tab-bar")).toContainElement(
      screen.getByRole("link", { name: "首页" }),
    );
    expect(screen.getByRole("link", { name: "首页" })).toHaveAttribute("aria-current", "page");
    const links = ["首页", "时间轴", "贡献", "设置"];
    for (const name of links) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
  });

  it("renders only the sidebar at 1024px and above", async () => {
    stubViewport(true);
    renderAt("/events");
    expect(await screen.findByRole("complementary", { name: "侧边栏" })).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-tab-bar")).toBeNull();
    expect(screen.getAllByRole("navigation", { name: "主导航" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "时间轴" })).toHaveAttribute("aria-current", "page");
  });

  it("keeps MiniPlayer between main and the tab bar in DOM order", async () => {
    stubViewport(false);
    renderAt("/");
    const main = await screen.findByRole("main");
    const mini = screen.getByTestId("mini-player");
    const tabBar = screen.getByTestId("mobile-tab-bar");
    expect(main.compareDocumentPosition(mini) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mini.compareDocumentPosition(tabBar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("hides the tab bar and mini player on the full player route", async () => {
    stubViewport(false);
    renderAt("/player");
    await screen.findByRole("heading", { name: "秋酿 (Live)" });
    expect(screen.queryByTestId("mobile-tab-bar")).toBeNull();
    expect(screen.queryByTestId("mini-player")).toBeNull();
  });
});
```

更新 `shellA11y.test.tsx`：import 从 `../components/Shell` 改为 `../app/AppChrome`，两处 JSX `<Shell>` 改为 `<AppChrome>`，其余断言（`main#main-content`、`tabindex=-1`、`navigation 主导航`、`跳到主要内容` 指向 `#main-content`、点击后焦点到 main）不变。

更新 `app.smoke.test.tsx`：

```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AppRoutes } from "../app/App";

describe("app shell", () => {
  it("renders navigation and the home page", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "NextTimePlayer" })).toBeInTheDocument();
    for (const name of ["首页", "时间轴", "贡献", "设置"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(await screen.findByLabelText("搜索演出")).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/appChrome.test.tsx src/__tests__/shellA11y.test.tsx src/__tests__/app.smoke.test.tsx`
Expected: FAIL —— 无 `AppChrome`/`mobile-tab-bar`，导航仍是「全部演出」。

- [ ] **Step 3: 实现 `useIsDesktop.ts`**

```ts
import { useSyncExternalStore } from "react";

const QUERY = "(min-width: 1024px)";

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined;
  }
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function getSnapshot(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia(QUERY).matches;
}

export function useIsDesktop(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
```

- [ ] **Step 4: 实现导航组件与 MiniPlayer**

`apps/web/src/components/MobileTabBar.tsx`：

```tsx
import { NavLink } from "react-router";
import { Gearshape, HandRaised, House, MusicNoteList, type IconProps } from "./icons";

const ITEMS: Array<{ to: string; label: string; icon: (props: IconProps) => React.ReactElement }> = [
  { to: "/", label: "首页", icon: House },
  { to: "/events", label: "时间轴", icon: MusicNoteList },
  { to: "/me/contributions", label: "贡献", icon: HandRaised },
  { to: "/settings", label: "设置", icon: Gearshape },
];

export function MobileTabBar() {
  return (
    <nav
      aria-label="主导航"
      data-testid="mobile-tab-bar"
      className="fixed inset-x-0 bottom-0 z-40 material-bar hairline-t"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="flex h-[49px]">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <li key={to} className="flex-1">
            <NavLink
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `flex h-full flex-col items-center justify-center gap-0.5 text-caption2 ${
                  isActive ? "text-accent-text" : "text-ink-2"
                }`
              }
            >
              <Icon size={24} />
              <span>{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
```

`apps/web/src/components/DesktopSidebar.tsx`：

```tsx
import { Link, NavLink } from "react-router";
import { useCatalogStore } from "../lib/catalogStore";
import { CatMark, Gearshape, HandRaised, House, MusicNoteList, type IconProps } from "./icons";

const ITEMS: Array<{ to: string; label: string; icon: (props: IconProps) => React.ReactElement }> = [
  { to: "/", label: "首页", icon: House },
  { to: "/events", label: "时间轴", icon: MusicNoteList },
  { to: "/me/contributions", label: "贡献", icon: HandRaised },
  { to: "/settings", label: "设置", icon: Gearshape },
];

export function DesktopSidebar() {
  const sync = useCatalogStore((s) => s.sync);
  return (
    <aside
      aria-label="侧边栏"
      className="fixed inset-y-0 left-0 z-40 flex w-60 flex-col material-bar hairline-r px-3 pb-3"
      style={{ paddingTop: "calc(env(safe-area-inset-top) + 12px)" }}
    >
      <Link to="/" className="flex items-center gap-2 px-2 py-1 text-headline font-semibold text-ink">
        <CatMark size={16} className="text-accent" />
        NextTimePlayer
      </Link>
      <nav aria-label="主导航" className="mt-4 flex flex-col gap-0.5">
        {ITEMS.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={({ isActive }) =>
              `flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-body ${
                isActive ? "bg-fill font-semibold text-ink" : "text-ink"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={20} className={isActive ? "text-accent" : "text-ink-2"} />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto px-2.5 text-footnote text-ink-2">
        {sync.running
          ? "同步中…"
          : sync.releaseVersion !== null
            ? `资料库 r${sync.releaseVersion}`
            : "未同步"}
      </div>
    </aside>
  );
}
```

`apps/web/src/components/NavBar.tsx`：

```tsx
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ChevronLeft } from "./icons";

export function NavBar({
  back,
  title,
  actions,
}: {
  back: { to: string; label: string };
  title?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="sticky top-0 z-20 -mx-4 material-bar hairline-b" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex h-11 items-center gap-2 px-2">
        <Link
          to={back.to}
          className="flex min-h-11 shrink-0 items-center gap-0.5 rounded-lg px-1.5 text-subhead text-accent-text"
        >
          <ChevronLeft size={18} />
          <span>{back.label}</span>
        </Link>
        {title !== undefined && title !== "" ? (
          <h1 className="min-w-0 flex-1 truncate text-headline font-semibold text-ink">{title}</h1>
        ) : (
          <span className="flex-1" />
        )}
        {actions !== undefined ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
    </div>
  );
}
```

`apps/web/src/components/PageHeader.tsx`：

```tsx
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { useIsDesktop } from "../app/useIsDesktop";
import { ChevronLeft } from "./icons";
import { NavBar } from "./NavBar";

export function PageHeader({
  title,
  back,
  actions,
}: {
  title: string;
  back?: { to: string; label: string };
  actions?: ReactNode;
}) {
  const desktop = useIsDesktop();
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setSlot(document.getElementById("page-header-slot"));
  }, [desktop]);

  if (desktop) {
    const row = (
      <header className="flex items-center gap-3 py-2">
        {back !== undefined ? (
          <Link
            to={back.to}
            className="flex shrink-0 items-center gap-0.5 text-subhead text-accent-text"
          >
            <ChevronLeft size={17} />
            {back.label}
          </Link>
        ) : null}
        <h1 className="min-w-0 flex-1 truncate text-title2 font-bold text-ink">{title}</h1>
        {actions !== undefined ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </header>
    );
    return slot !== null ? createPortal(row, slot) : row;
  }

  if (back !== undefined) {
    return <NavBar back={back} title={title} actions={actions} />;
  }

  return (
    <header className="pb-4 pt-2">
      <h1 className="text-large-title text-ink">{title}</h1>
      {actions !== undefined ? <div className="mt-3">{actions}</div> : null}
    </header>
  );
}
```

`apps/web/src/components/MiniPlayer.tsx`（整文件替换）：

```tsx
import { Link } from "react-router";
import { useIsDesktop } from "../app/useIsDesktop";
import { coverColors } from "../lib/cover";
import { setlistMatchLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";
import { BackwardEnd, ForwardEnd, Pause, Play } from "./icons";

export function MiniPlayer() {
  const desktop = useIsDesktop();
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const playing = usePlayerStore((s) => s.playing);
  const loading = usePlayerStore((s) => s.loading);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const toggle = usePlayerStore((s) => s.toggle);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);

  const track = queue[currentIndex];
  if (track === undefined) return null;
  const [from, to] = coverColors(track.eventId);
  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  return (
    <div
      data-testid="mini-player"
      className={`fixed right-0 z-30 material-bar hairline-t rise-in ${desktop ? "bottom-0 left-60" : "left-0"}`}
      style={desktop ? undefined : { bottom: "calc(49px + env(safe-area-inset-bottom))" }}
    >
      <div aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-line">
        <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <div className={`mx-auto flex h-14 items-center gap-3 px-4 ${desktop ? "max-w-[840px] px-6" : ""}`}>
        <div
          aria-hidden="true"
          className="h-10 w-10 shrink-0 rounded-lg"
          style={{ background: `linear-gradient(140deg, ${from}, ${to})` }}
        />
        <Link to="/player" className="min-w-0 flex-1">
          <p className="truncate text-headline text-ink">{loading ? "加载中…" : track.title}</p>
          <p className="truncate text-footnote text-ink-2">
            {track.setlistMatch ? setlistMatchLabel(track.setlistMatch) : track.sourceLabel}
          </p>
        </Link>
        <button type="button" aria-label="上一首" onClick={prev} className="flex h-11 w-11 items-center justify-center text-ink">
          <BackwardEnd size={20} />
        </button>
        <button
          type="button"
          aria-label={playing ? "暂停" : "播放"}
          onClick={toggle}
          className="flex h-11 w-11 items-center justify-center text-ink"
        >
          {playing ? <Pause size={26} /> : <Play size={26} />}
        </button>
        <button type="button" aria-label="下一首" onClick={next} className="flex h-11 w-11 items-center justify-center text-ink">
          <ForwardEnd size={20} />
        </button>
      </div>
    </div>
  );
}
```

- [ ] **Step 5: 实现 `AppChrome.tsx` 并接入 App**

`apps/web/src/app/AppChrome.tsx`：

```tsx
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { DesktopSidebar } from "../components/DesktopSidebar";
import { InstallBanner } from "../components/InstallBanner";
import { MiniPlayer } from "../components/MiniPlayer";
import { MobileTabBar } from "../components/MobileTabBar";
import { OfflineBanner } from "../components/OfflineBanner";
import { UpdateBanner } from "../components/UpdateBanner";
import { useIsDesktop } from "./useIsDesktop";

export function AppChrome({ children }: { children: ReactNode }) {
  const desktop = useIsDesktop();
  const { pathname } = useLocation();
  const isPlayer = pathname === "/player";
  const wide = isPlayer;
  return (
    <div className={`min-h-dvh ${desktop ? "pl-60" : ""}`}>
      <a
        href="#main-content"
        onClick={() => {
          document.getElementById("main-content")?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-ink"
      >
        跳到主要内容
      </a>
      {desktop ? <DesktopSidebar /> : null}
      <div
        className={`mx-auto w-full ${
          desktop ? `px-6 pb-4 pt-4 ${wide ? "max-w-[1040px]" : "max-w-[840px]"}` : "px-4"
        }`}
      >
        {desktop ? <div id="page-header-slot" /> : null}
        <div className="space-y-2 pt-2">
          <OfflineBanner />
          <InstallBanner />
          <UpdateBanner />
        </div>
        <main
          id="main-content"
          tabIndex={-1}
          className={
            desktop
              ? wide
                ? "pb-[calc(env(safe-area-inset-bottom)+24px)] pt-3"
                : "pb-24 pt-3"
              : isPlayer
                ? "pb-[calc(env(safe-area-inset-bottom)+16px)]"
                : "pb-[calc(49px+56px+env(safe-area-inset-bottom)+16px)]"
          }
        >
          {children}
        </main>
      </div>
      {isPlayer ? null : <MiniPlayer />}
      {desktop || isPlayer ? null : <MobileTabBar />}
    </div>
  );
}
```

`apps/web/src/app/App.tsx`：删除 `import { Shell } from "../components/Shell";`，改为 `import { AppChrome } from "./AppChrome";`；把 `<Shell>` / `</Shell>` 换成 `<AppChrome>` / `</AppChrome>`。

删除 `apps/web/src/components/Shell.tsx`（执行 `rm apps/web/src/components/Shell.tsx`，提交时 `git rm`）。

- [ ] **Step 6: 跑测试与回归**

Run:
`pnpm --filter web exec vitest run src/__tests__/appChrome.test.tsx src/__tests__/shellA11y.test.tsx src/__tests__/app.smoke.test.tsx src/__tests__/miniPlayer.test.tsx src/__tests__/playerPage.test.tsx`
Expected: PASS。若 `playerPage` 中「/player 隐藏全局 MiniPlayer」用例失败，检查 `AppChrome` 的 `isPlayer` 判断是否按 `pathname` 精确匹配。

- [ ] **Step 7: 提交**

```bash
git add apps/web/src/app apps/web/src/components/MobileTabBar.tsx apps/web/src/components/DesktopSidebar.tsx apps/web/src/components/NavBar.tsx apps/web/src/components/PageHeader.tsx apps/web/src/components/MiniPlayer.tsx apps/web/src/__tests__/appChrome.test.tsx apps/web/src/__tests__/shellA11y.test.tsx apps/web/src/__tests__/app.smoke.test.tsx
git rm apps/web/src/components/Shell.tsx
git commit -m "feat(web): 响应式外壳 AppChrome 与双端导航"
```

---

### Task 6: 首页 HomePage + EventRow

**Files:**
- Create: `apps/web/src/components/EventRow.tsx`
- Modify: `apps/web/src/routes/HomePage.tsx`（整文件替换）
- Test: `apps/web/src/__tests__/eventRow.test.tsx`（新建）

**Interfaces:**
- Consumes: Task 5 `PageHeader`；Task 3 `InsetGroup`、`SearchField`；Task 2 `ChevronRight`；`formatEventDate`、`performanceTypeLabel`。
- Produces: `EventRow({ event: EventRecord })` —— `<Link>` 到 `/events/:id`，主行 `text-headline` 单行截断，副行 `YYYY.MM.DD · 类型 · 城市 · 场馆`（沿用 `formatEventDate` 的点号格式），右 `ChevronRight`。

- [ ] **Step 1: 写失败测试**

新建 `apps/web/src/__tests__/eventRow.test.tsx`：

```tsx
import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { EventRow } from "../components/EventRow";

const event: EventRecord = {
  schemaVersion: 1,
  id: "11111111-1111-4111-8111-111111111111",
  kind: "event",
  revision: 1,
  updatedAt: "2026-01-01T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "巡演",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: null },
    setlistStatus: "partial",
    setlist: [],
    links: [],
  },
};

describe("EventRow", () => {
  it("renders a single link row with title, metadata and chevron", () => {
    const { container } = render(
      <MemoryRouter>
        <EventRow event={event} />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: /长春站巡演/ });
    expect(link).toHaveAttribute("href", `/events/${event.id}`);
    expect(screen.getByText("2022.07.29 · 专场 · 长春 · GIGO演艺广场")).toBeInTheDocument();
    expect(screen.getByText("长春站巡演").className).toContain("text-headline");
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/eventRow.test.tsx`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现 `EventRow.tsx`**

```tsx
import type { EventRecord } from "@nexttimeplayer/shared";
import { Link } from "react-router";
import { formatEventDate, performanceTypeLabel } from "../lib/format";
import { ChevronRight } from "./icons";

export function EventRow({ event }: { event: EventRecord }) {
  const { data } = event;
  const subtitle = [
    formatEventDate(data.time.date),
    performanceTypeLabel(data.performanceType),
    data.location.city,
    data.location.venue,
  ]
    .filter((value): value is string => Boolean(value))
    .join(" · ");
  return (
    <Link
      to={`/events/${event.id}`}
      className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors duration-150 hover:bg-fill active:bg-fill"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-headline text-ink">{data.title}</span>
        {subtitle !== "" ? <span className="mt-0.5 block truncate text-footnote text-ink-2">{subtitle}</span> : null}
      </span>
      <ChevronRight size={15} className="shrink-0 text-ink-3" />
    </Link>
  );
}
```

- [ ] **Step 4: 重写 HomePage**

```tsx
import { useMemo, useState } from "react";
import { EventRow } from "../components/EventRow";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { EventListSkeleton } from "../components/Skeleton";
import { InsetGroup } from "../components/ui/InsetGroup";
import { SearchField } from "../components/ui/SearchField";
import { getSearchIndex, useCatalogStore } from "../lib/catalogStore";
import { useOnline } from "../lib/network";
import { searchEvents } from "../lib/search";

export function HomePage() {
  const events = useCatalogStore((s) => s.events);
  const ready = useCatalogStore((s) => s.ready);
  const sync = useCatalogStore((s) => s.sync);
  const [query, setQuery] = useState("");
  const online = useOnline();

  const results = useMemo(() => {
    const fuse = getSearchIndex();
    return fuse && query.trim() ? searchEvents(fuse, query, 20) : [];
  }, [query, events]);

  const recent = events.slice(0, 6);

  return (
    <div className="space-y-4">
      <PageHeader
        title="NextTimePlayer"
        actions={
          <div className="w-full lg:w-[300px]">
            <SearchField value={query} onChange={setQuery} />
          </div>
        }
      />
      {sync.error && events.length > 0 ? (
        <p className="px-1 text-footnote text-danger">资料库同步失败：{sync.error}（当前显示本地缓存内容）</p>
      ) : null}
      {!ready ? (
        <EventListSkeleton />
      ) : events.length === 0 ? (
        !online ? (
          <EmptyState title="需要联网完成资料同步" hint="首次使用需联网同步演出资料库；已缓存的音频仍可离线播放" />
        ) : sync.error ? (
          <EmptyState title="资料库同步失败" hint={sync.error} />
        ) : (
          <EmptyState title="资料库为空" hint="请检查网络后到设置页手动更新" />
        )
      ) : query.trim() ? (
        results.length === 0 ? (
          <EmptyState title="没有匹配的演出" hint="换个关键词试试：城市、场馆或歌名" />
        ) : (
          <InsetGroup>
            {results.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </InsetGroup>
        )
      ) : (
        <InsetGroup title="最近演出">
          {recent.map((event) => (
            <EventRow key={event.id} event={event} />
          ))}
        </InsetGroup>
      )}
    </div>
  );
}
```

注意：`EventCard` 仍被 `YearTimeline` 引用，本任务**不删除** `EventCard.tsx`，Task 7 完成后删除。

- [ ] **Step 5: 跑测试并回归**

Run: `pnpm --filter web exec vitest run src/__tests__/eventRow.test.tsx src/__tests__/pages.test.tsx src/__tests__/homeOffline.test.tsx src/__tests__/loadingStates.test.tsx`
Expected: PASS（`pages` 首页搜索仍用 `findByLabelText("搜索演出")` 与文本断言）。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/components/EventRow.tsx apps/web/src/routes/HomePage.tsx apps/web/src/__tests__/eventRow.test.tsx
git commit -m "feat(web): 首页改用 Apple 大标题与事件行列表"
```

---

### Task 7: 时间轴 EventsPage + FilterBar + YearTimeline（并删除 EventCard）

**Files:**
- Rewrite: `apps/web/src/components/FilterBar.tsx`
- Modify: `apps/web/src/components/YearTimeline.tsx`
- Modify: `apps/web/src/routes/EventsPage.tsx`
- Delete: `apps/web/src/components/EventCard.tsx`
- Test: `apps/web/src/__tests__/filterBar.test.tsx`（新建）；Modify: `pages.test.tsx` 无需改动（回归）

**Interfaces:**
- Consumes: Task 6 `EventRow`；Task 5 `PageHeader`；Task 3 `SelectField`、`Switch`、`InsetGroup`。
- Produces: `FilterBar({ cities, types, filters, onChange })`，`Filters { city: string; performanceType: string; hasBilibili: boolean }` 不变；select 可访问名 `按城市筛选` / `按类型筛选`；开关可访问名 `仅有 B站 视频`。

- [ ] **Step 1: 写失败测试**

新建 `apps/web/src/__tests__/filterBar.test.tsx`：

```tsx
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { FilterBar, type Filters } from "../components/FilterBar";

function Harness() {
  const [filters, setFilters] = useState<Filters>({ city: "", performanceType: "", hasBilibili: false });
  return (
    <FilterBar
      cities={["长春", "上海"]}
      types={["专场", "音乐节"]}
      filters={filters}
      onChange={setFilters}
    />
  );
}

describe("FilterBar", () => {
  it("keeps the native selects and moves the B站 filter to a switch", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.selectOptions(screen.getByLabelText("按城市筛选"), "长春");
    expect(screen.getByLabelText("按城市筛选")).toHaveValue("长春");
    await user.selectOptions(screen.getByLabelText("按类型筛选"), "音乐节");
    expect(screen.getByLabelText("按类型筛选")).toHaveValue("音乐节");
    const toggle = screen.getByRole("switch", { name: "仅有 B站 视频" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(screen.getByRole("switch", { name: "仅有 B站 视频" })).toHaveAttribute("aria-checked", "true");
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/filterBar.test.tsx`
Expected: FAIL —— 现有 checkbox 无 `switch` 角色。

- [ ] **Step 3: 重写 FilterBar**

```tsx
import { SelectField } from "./ui/SelectField";
import { Switch } from "./ui/Switch";

interface Filters {
  city: string;
  performanceType: string;
  hasBilibili: boolean;
}

export function FilterBar({
  cities,
  types,
  filters,
  onChange,
}: {
  cities: string[];
  types: string[];
  filters: Filters;
  onChange: (next: Filters) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 rounded-xl bg-surface px-3">
      <SelectField label="按城市筛选" value={filters.city} onChange={(city) => onChange({ ...filters, city })}>
        <option value="">全部城市</option>
        {cities.map((city) => (
          <option key={city} value={city}>
            {city}
          </option>
        ))}
      </SelectField>
      <span aria-hidden="true" className="h-5 w-px bg-line" />
      <SelectField
        label="按类型筛选"
        value={filters.performanceType}
        onChange={(performanceType) => onChange({ ...filters, performanceType })}
      >
        <option value="">全部类型</option>
        {types.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </SelectField>
      <div className="ml-auto flex min-h-11 items-center gap-2">
        <span className="text-subhead text-ink">仅有 B站 视频</span>
        <Switch
          checked={filters.hasBilibili}
          onChange={(hasBilibili) => onChange({ ...filters, hasBilibili })}
          aria-label="仅有 B站 视频"
        />
      </div>
    </div>
  );
}

export type { Filters };
```

- [ ] **Step 4: 重写 YearTimeline 与 EventsPage**

`apps/web/src/components/YearTimeline.tsx`：

```tsx
import type { EventRecord } from "@nexttimeplayer/shared";
import { yearOf } from "../lib/format";
import { EventRow } from "./EventRow";

export function YearTimeline({ events }: { events: EventRecord[] }) {
  const groups = new Map<string, EventRecord[]>();
  for (const event of events) {
    const year = yearOf(event.data.time.date);
    const bucket = groups.get(year) ?? [];
    bucket.push(event);
    groups.set(year, bucket);
  }
  const years = [...groups.keys()].sort((a, b) => b.localeCompare(a));
  return (
    <div className="space-y-5">
      {years.map((year) => (
        <section key={year}>
          <h2 className="mb-2 px-4 text-footnote text-ink-2">{year}</h2>
          <div className="overflow-hidden rounded-xl bg-surface [&>*+*]:hairline-t">
            {(groups.get(year) ?? []).map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
```

`apps/web/src/routes/EventsPage.tsx`：

```tsx
import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { FilterBar, type Filters } from "../components/FilterBar";
import { PageHeader } from "../components/PageHeader";
import { EventListSkeleton } from "../components/Skeleton";
import { YearTimeline } from "../components/YearTimeline";
import { useCatalogStore } from "../lib/catalogStore";
import { performanceTypeLabel } from "../lib/format";

export function EventsPage() {
  const events = useCatalogStore((s) => s.events);
  const ready = useCatalogStore((s) => s.ready);
  const [filters, setFilters] = useState<Filters>({ city: "", performanceType: "", hasBilibili: false });

  const cities = useMemo(
    () => [...new Set(events.map((e) => e.data.location.city).filter((c): c is string => Boolean(c)))].sort(),
    [events],
  );
  const types = useMemo(
    () => [...new Set(events.map((e) => performanceTypeLabel(e.data.performanceType)))],
    [events],
  );

  const filtered = useMemo(
    () =>
      events.filter((e) => {
        if (filters.city && e.data.location.city !== filters.city) return false;
        if (filters.performanceType && performanceTypeLabel(e.data.performanceType) !== filters.performanceType)
          return false;
        if (filters.hasBilibili && !e.data.links.some((l) => /bilibili\.com|b23\.tv/.test(l.url))) return false;
        return true;
      }),
    [events, filters],
  );

  const header = (
    <PageHeader
      title="时间轴"
      actions={<FilterBar cities={cities} types={types} filters={filters} onChange={setFilters} />}
    />
  );

  if (!ready) {
    return (
      <div className="space-y-4">
        {header}
        <EventListSkeleton />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {header}
      {filtered.length === 0 ? (
        <EmptyState title="没有符合条件的演出" hint="调整筛选条件试试" />
      ) : (
        <YearTimeline events={filtered} />
      )}
    </div>
  );
}
```

删除 `EventCard`：`git rm apps/web/src/components/EventCard.tsx`，并确认无引用：`grep -rn "EventCard" apps/web/src` 输出为空。

- [ ] **Step 5: 跑测试与回归**

Run:
`pnpm --filter web exec vitest run src/__tests__/filterBar.test.tsx src/__tests__/pages.test.tsx src/__tests__/loadingStates.test.tsx`
Expected: PASS；`pages` 时间轴仍见「长春站巡演」与「2022」。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/components/FilterBar.tsx apps/web/src/components/YearTimeline.tsx apps/web/src/routes/EventsPage.tsx apps/web/src/__tests__/filterBar.test.tsx
git rm apps/web/src/components/EventCard.tsx
git commit -m "feat(web): 时间轴筛选与年份分组换装"
```

---

### Task 8: 演出详情 EventDetailPage 与四个面板

**Files:**
- Modify: `apps/web/src/routes/EventDetailPage.tsx`
- Modify: `apps/web/src/components/SetlistPanel.tsx`、`LinkList.tsx`、`EventTracks.tsx`、`ContributionPanel.tsx`
- Test: 回归 `pages.test.tsx`、`eventTracks.test.tsx`、`contributionPanel.test.tsx`、`loadingStates.test.tsx`

**Interfaces:**
- Consumes: Task 5 `PageHeader`；Task 3 `Button`、`Badge`、`ListRow`、`InsetGroup`；Task 2 图标。
- Produces: 详情页导航 `PageHeader({ title: data.title, back: { to: "/events", label: "时间轴" } })`；四个面板保持全部既有文案/角色/`data-testid="contribution-diff"`。

- [ ] **Step 1: 写失败测试**

在 `pages.test.tsx` 的 `renders setlist and links on the detail page` 用例中追加断言（其余不动）：

```tsx
expect(screen.getByRole("heading", { name: "长春站巡演" })).toBeInTheDocument();
```

（不额外断言「时间轴」返回链接：详情页同时存在 TabBar 的同名链接，`getByRole("link", { name: /时间轴/ })` 会产生多匹配；返回导航由 Task 5/7 的测试覆盖。）

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/pages.test.tsx`
Expected: FAIL —— 详情页标题仍用宋体 h1 且无「时间轴」返回链接（现有「← 返回时间轴」文本名不同，`/时间轴/` 可匹配旧链接，但 heading 断言可匹配旧 h1；若两条都通过，继续执行 Step 3 仍需要结构改造，本步骤的失败点允许来自后续断言）。

- [ ] **Step 3: 重写 EventDetailPage**

```tsx
import { useNavigate, useParams } from "react-router";
import { ContributionPanel } from "../components/ContributionPanel";
import { EmptyState } from "../components/EmptyState";
import { EventTracks } from "../components/EventTracks";
import { LinkList } from "../components/LinkList";
import { PageHeader } from "../components/PageHeader";
import { SetlistPanel } from "../components/SetlistPanel";
import { Skeleton } from "../components/Skeleton";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
import { isBilibiliUrl } from "../lib/bili";
import { useCatalogStore } from "../lib/catalogStore";
import { formatEventDate, performanceTypeLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";

export function EventDetailPage() {
  const { id } = useParams();
  const event = useCatalogStore((s) => (id ? s.events.find((e) => e.id === id) : undefined));
  const ready = useCatalogStore((s) => s.ready);
  const playEvent = usePlayerStore((s) => s.playEvent);
  const playerLoading = usePlayerStore((s) => s.loading);
  const navigate = useNavigate();

  if (!ready) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">正在加载演出详情…</span>
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-2/3" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }
  if (!event) {
    return <EmptyState title="未找到该演出" hint="可能已合并或移除，请从列表重新进入" />;
  }
  const { data } = event;
  const hasBiliVideo = data.links.some((link) => isBilibiliUrl(link.url));
  return (
    <article className="space-y-5">
      <PageHeader title={data.title} back={{ to: "/events", label: "时间轴" }} />
      <header className="space-y-1 px-1">
        <p className="text-footnote text-ink-2">
          {formatEventDate(data.time.date)} · {performanceTypeLabel(data.performanceType)} · {data.originalType}
        </p>
        <p className="text-footnote text-ink-2">
          {[data.location.region, data.location.city, data.location.venue, data.location.address]
            .filter(Boolean)
            .join(" · ") || "地点未知"}
        </p>
      </header>
      <InsetGroup title="歌单">
        <div className="px-4 py-3">
          <SetlistPanel entries={data.setlist} status={data.setlistStatus} />
        </div>
      </InsetGroup>
      <InsetGroup title="现场视频">
        <div className="space-y-3 px-4 py-3">
          {hasBiliVideo ? (
            <Button
              variant="filled"
              disabled={playerLoading}
              onClick={() => {
                void playEvent(event);
                navigate("/player");
              }}
            >
              播放整场
            </Button>
          ) : null}
          <LinkList links={data.links} />
        </div>
      </InsetGroup>
      <ContributionPanel event={event} />
      <EventTracks event={event} />
      <p className="px-1 text-footnote text-ink-2">
        记录 revision {event.revision} · 更新于 {event.updatedAt.slice(0, 10)}
      </p>
    </article>
  );
}
```

- [ ] **Step 4: 面板换装**

`apps/web/src/components/SetlistPanel.tsx` —— 保持全部文本，渲染为行式列表（父级已提供 InsetGroup 容器，本组件不套卡片）：

```tsx
import type { SetlistEntry } from "@nexttimeplayer/shared";
import { setlistStatusLabel } from "../lib/format";

export function SetlistPanel({ entries, status }: { entries: SetlistEntry[]; status: string }) {
  if (entries.length === 0) {
    return <p className="text-subhead text-ink-2">暂无歌单记录（状态：{setlistStatusLabel(status)}）</p>;
  }
  const sections = new Map<string, SetlistEntry[]>();
  for (const entry of entries) {
    const bucket = sections.get(entry.section) ?? [];
    bucket.push(entry);
    sections.set(entry.section, bucket);
  }
  return (
    <div className="space-y-3">
      {[...sections.entries()].map(([section, items]) => (
        <div key={section}>
          {section !== "main" ? (
            <p className="mb-1 text-caption uppercase text-ink-2">{section}</p>
          ) : null}
          <ol className="[&>li+li]:hairline-t">
            {[...items]
              .sort((a, b) => a.position - b.position)
              .map((entry) => (
                <li key={entry.id} className="flex min-h-11 items-center gap-3 py-1.5 text-body text-ink">
                  <span className="tabular w-6 shrink-0 text-right text-footnote text-ink-2">{entry.position}</span>
                  <span className="min-w-0">
                    {entry.parts.map((p) => p.title).join(" + ")}
                    {entry.note ? `（${entry.note}）` : ""}
                  </span>
                </li>
              ))}
          </ol>
        </div>
      ))}
      <p className="text-footnote text-ink-2">歌单完整度：{setlistStatusLabel(status)}</p>
    </div>
  );
}
```

`apps/web/src/components/LinkList.tsx`：

```tsx
import type { RecordLink } from "@nexttimeplayer/shared";
import { ArrowUpRight } from "./icons";
import { Badge } from "./ui/Badge";

const isBilibili = (url: string) => /bilibili\.com|b23\.tv/.test(url);

export function LinkList({ links }: { links: RecordLink[] }) {
  if (links.length === 0) {
    return <p className="text-subhead text-ink-2">暂无关联视频，欢迎通过下方贡献面板补充。</p>;
  }
  return (
    <ul className="[&>li+li]:hairline-t">
      {links.map((link) => (
        <li key={link.url}>
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-11 items-center gap-2 py-2 text-body text-ink hover:bg-fill"
          >
            <Badge tone={isBilibili(link.url) ? "info" : "neutral"}>
              {isBilibili(link.url) ? "B站" : "外链"}
            </Badge>
            <span className="min-w-0 flex-1 truncate">{link.label}</span>
            <ArrowUpRight size={17} className="shrink-0 text-ink-3" />
          </a>
        </li>
      ))}
    </ul>
  );
}
```

`apps/web/src/components/EventTracks.tsx` —— 仅改 JSX 层（逻辑与文案不动）：导入 `Button`；标题改为 `text-headline`；容器 `rounded-xl bg-surface` 去掉 `border`、行间距改 `[&>li+li]:hairline-t`；「整场缓存」改 `<Button variant="plain" disabled={!online}>整场缓存</Button>`；「缓存」改 `<Button variant="plain" className="min-h-11 px-2 text-caption">缓存</Button>`；「删除」改 `<Button variant="plain" className="min-h-11 px-2 text-caption text-ink-2">删除</Button>`；「需联网」用 `<Badge tone="neutral">需联网</Badge>`（导入 Badge）；其余文本（`正在解析视频信息…`、`未能解析在线曲目，仅显示已缓存曲目`、`视频信息解析失败，暂时无法缓存`、`没有可缓存的曲目`、`已缓存`、百分比）逐字保留。外层 `<section>` 标题与按钮行保持 `flex items-center justify-between gap-3 mb-2`。

`apps/web/src/components/ContributionPanel.tsx` —— 仅做以下替换，逻辑零改动：

1. 顶部导入 `Button`、`Badge`、`Switch`。
2. 常量替换：

```ts
const INPUT_CLASS = "min-h-11 w-full rounded-[10px] bg-fill px-3 py-2 text-body text-ink placeholder:text-ink-2";
const PRIMARY_CLASS = "inline-flex min-h-11 items-center justify-center rounded-[10px] bg-accent-fill px-4 text-subhead font-semibold text-on-accent disabled:opacity-50";
```

3. `tabButton` 改为：

```tsx
const tabButton = (value: Tab, label: string) => (
  <button
    type="button"
    role="tab"
    aria-selected={tab === value}
    onClick={() => switchTab(value)}
    className={`min-h-11 rounded-full px-4 text-subhead ${
      tab === value ? "bg-accent-fill font-semibold text-on-accent" : "bg-fill text-ink-2"
    }`}
  >
    {label}
  </button>
);
```

4. 外层 `<section className="space-y-3 rounded-xl border border-line p-4">` 改为 `<section className="space-y-3 rounded-xl bg-surface p-4">`；`<h2 className="font-serif-cn text-lg font-bold">贡献资料</h2>` 改为 `<h2 className="text-headline text-ink">贡献资料</h2>`。
5. 所有 `<button type="button" className={PRIMARY_CLASS}>`（预览变更、提交贡献、仍然提交）改为 `<Button variant="filled">`（保留 `disabled` 与 `onClick`）；`取消` 按钮改 `<Button variant="plain">取消</Button>`。
6. 所有错误文本 `text-accent` 改 `text-danger`；所有链接 `text-accent` 改 `text-accent-text`；疑似重复卡片 `border-accent` 改 `border-danger`。
7. 「我已确认以上内容真实准确」保持原生 checkbox 与 `min-h-11` label（贡献页不改 switch）。
8. `border-t border-line pt-3` 的 GitHub 快捷入口区改 `hairline-t pt-3`。

- [ ] **Step 5: 跑测试与回归**

Run:
`pnpm --filter web exec vitest run src/__tests__/pages.test.tsx src/__tests__/eventTracks.test.tsx src/__tests__/contributionPanel.test.tsx src/__tests__/loadingStates.test.tsx`
Expected: PASS。若 `pages` 报 heading 重复，确认详情页 body 内不再保留第二个 `<h1>`。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/routes/EventDetailPage.tsx apps/web/src/components/SetlistPanel.tsx apps/web/src/components/LinkList.tsx apps/web/src/components/EventTracks.tsx apps/web/src/components/ContributionPanel.tsx
git commit -m "feat(web): 演出详情与面板换装 iOS 分组样式"
```

---

### Task 9: 播放页 PlayerPage

**Files:**
- Rewrite: `apps/web/src/routes/PlayerPage.tsx`
- Test: Modify `apps/web/src/__tests__/playerPage.test.tsx`（追加两条断言）；回归 `lyricsPanel.test.tsx`、`miniPlayer.test.tsx`

**Interfaces:**
- Consumes: Task 5 `NavBar`、`useIsDesktop`；Task 3 `Button`；Task 2 `ChevronLeft`、`BackwardEnd`、`ForwardEnd`、`Play`、`Pause`、`SpeakerWave`、`ArrowUpRight`；既有 `LyricsPanel`、playerStore。
- Produces: 全屏播放页；移动端 NavBar 仅「返回演出」；桌面双栏 320 + 1fr；`h1` 曲名、`slider aria-label="拖动进度"`、`role="status"` 缓冲环、三键 `上一首/播放|暂停/下一首` 全部保留。

- [ ] **Step 1: 写失败测试**

在 `playerPage.test.tsx` 的 `renders the current track, badge and queue` 用例追加：

```tsx
expect(screen.queryByText("⏮")).toBeNull();
expect(screen.queryByText("⏸")).toBeNull();
expect(screen.getByRole("button", { name: "上一首" }).querySelector("svg")).not.toBeNull();
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/playerPage.test.tsx`
Expected: FAIL —— 当前渲染 emoji `⏮`。

- [ ] **Step 3: 重写 PlayerPage**

```tsx
import { useEffect } from "react";
import { Link } from "react-router";
import { EmptyState } from "../components/EmptyState";
import { LyricsPanel } from "../components/LyricsPanel";
import { NavBar } from "../components/NavBar";
import { BackwardEnd, ChevronLeft, ForwardEnd, Pause, Play, SpeakerWave, ArrowUpRight } from "../components/icons";
import { Button } from "../components/ui/Button";
import { useIsDesktop } from "../app/useIsDesktop";
import { coverColors } from "../lib/cover";
import { getSettings } from "../lib/db";
import { formatClock, setlistMatchLabel } from "../lib/format";
import { usePlayerStore } from "../lib/playerStore";

export function PlayerPage() {
  const desktop = useIsDesktop();
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const playing = usePlayerStore((s) => s.playing);
  const loading = usePlayerStore((s) => s.loading);
  const position = usePlayerStore((s) => s.position);
  const duration = usePlayerStore((s) => s.duration);
  const error = usePlayerStore((s) => s.error);
  const eventId = usePlayerStore((s) => s.eventId);
  const eventTitle = usePlayerStore((s) => s.eventTitle);
  const toggle = usePlayerStore((s) => s.toggle);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);
  const seek = usePlayerStore((s) => s.seek);
  const retry = usePlayerStore((s) => s.retry);
  const playTrackAt = usePlayerStore((s) => s.playTrackAt);
  const retryLastEvent = usePlayerStore((s) => s.retryLastEvent);
  const lastEventBiliUrl = usePlayerStore((s) => s.lastEventBiliUrl);

  useEffect(() => {
    let cancelled = false;
    let sentinel: WakeLockSentinel | null = null;
    void getSettings()
      .then((settings) => {
        if (cancelled || !settings.wakeLock) return;
        if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
        void navigator.wakeLock
          .request("screen")
          .then((lock) => {
            if (cancelled) {
              void lock.release().catch(() => undefined);
              return;
            }
            sentinel = lock;
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (sentinel !== null) void sentinel.release().catch(() => undefined);
    };
  }, []);

  const backHref = eventId !== null ? `/events/${eventId}` : "/events";
  const backHeader = desktop ? (
    <Link to={backHref} className="inline-flex items-center gap-0.5 text-subhead text-accent-text">
      <ChevronLeft size={17} />
      返回演出
    </Link>
  ) : (
    <NavBar back={{ to: backHref, label: "返回演出" }} />
  );

  const track = queue[currentIndex];
  if (track === undefined) {
    if (loading) {
      return (
        <div className="space-y-4">
          {backHeader}
          <EmptyState title="正在准备播放" hint="正在解析 B站 视频信息…" />
        </div>
      );
    }
    if (error !== null) {
      return (
        <article className="space-y-4">
          {backHeader}
          <section className="space-y-3 rounded-xl bg-surface p-4 text-center text-subhead">
            <p className="text-danger">{error}</p>
            <Button variant="tinted" onClick={retryLastEvent}>
              重试
            </Button>
            {lastEventBiliUrl !== null ? (
              <a href={lastEventBiliUrl} target="_blank" rel="noreferrer" className="block text-accent-text">
                在 B站 看原视频 ↗
              </a>
            ) : null}
          </section>
        </article>
      );
    }
    return (
      <div className="space-y-4">
        {backHeader}
        <EmptyState title="还没有播放队列" hint="打开演出的详情页，点击「播放整场」" />
      </div>
    );
  }

  const [from, to] = coverColors(track.eventId);
  const seekValue = duration > 0 ? Math.min(position, duration) : 0;
  return (
    <article className="space-y-8 player-enter">
      {backHeader}
      <span className="sr-only">{eventTitle}</span>
      <div className={desktop ? "grid grid-cols-[320px_1fr] items-start gap-10" : "space-y-8"}>
        <div
          aria-hidden="true"
          className={`aspect-square rounded-2xl shadow-lg ${desktop ? "w-80" : "mx-auto w-56"}`}
          style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
        />
        <div className="space-y-8">
          <section className={`space-y-2 ${desktop ? "" : "text-center"}`}>
            <h1 className="text-title2 text-ink">{track.title}</h1>
            <p className="text-footnote text-ink-2">
              {track.setlistMatch ? setlistMatchLabel(track.setlistMatch) : track.sourceLabel}
            </p>
            {loading ? (
              <p role="status" className="flex items-center justify-center gap-2 text-footnote text-accent-text">
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent"
                />
                缓冲中…
              </p>
            ) : null}
          </section>
          <LyricsPanel track={track} />
          {error !== null ? (
            <section className="space-y-2 rounded-xl bg-surface p-3 text-center text-subhead">
              <p className="text-danger">{error}</p>
              <Button variant="tinted" onClick={retry}>
                重试
              </Button>
            </section>
          ) : null}
          <section className="space-y-1">
            <input
              type="range"
              aria-label="拖动进度"
              min={0}
              max={duration > 0 ? duration : 0}
              step={1}
              value={seekValue}
              onChange={(e) => seek(Number(e.currentTarget.value))}
              className="w-full accent-[color:var(--ntp-accent-fill)]"
            />
            <div className="tabular flex justify-between text-footnote text-ink-2">
              <span>{formatClock(position)}</span>
              <span>{formatClock(duration)}</span>
            </div>
          </section>
          <section className="flex items-center justify-center gap-6">
            <Button variant="plain" aria-label="上一首" className="min-w-11 px-2">
              <BackwardEnd size={22} />
            </Button>
            <button
              type="button"
              aria-label={playing ? "暂停" : "播放"}
              onClick={toggle}
              className="flex h-16 w-16 items-center justify-center rounded-full bg-accent-fill text-on-accent transition-transform duration-100 ease-out active:scale-[0.97]"
            >
              {playing ? <Pause size={30} /> : <Play size={30} />}
            </button>
            <Button variant="plain" aria-label="下一首" className="min-w-11 px-2">
              <ForwardEnd size={22} />
            </Button>
          </section>
          <a
            href={track.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1 text-subhead text-accent-text"
          >
            在 B站 看原视频
            <ArrowUpRight size={15} />
          </a>
          <InsetGroupQueue
            queue={queue}
            currentIndex={currentIndex}
            onSelect={playTrackAt}
          />
        </div>
      </div>
    </article>
  );
}

function InsetGroupQueue({
  queue,
  currentIndex,
  onSelect,
}: {
  queue: ReturnType<typeof usePlayerStore.getState>["queue"];
  currentIndex: number;
  onSelect: (index: number) => void;
}) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-headline text-ink">播放队列</h2>
      <ol className="overflow-hidden rounded-xl bg-surface [&>li+li]:hairline-t">
        {queue.map((item, index) => (
          <li key={`${item.trackKey}:${index}`}>
            <button
              type="button"
              onClick={() => onSelect(index)}
              className={`flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-body ${
                index === currentIndex ? "bg-accent/[0.12] text-accent-text" : "text-ink hover:bg-fill"
              }`}
            >
              <span className="tabular w-6 shrink-0 text-right text-footnote text-ink-2">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate">{item.title}</span>
              {item.setlistMatch ? (
                <span className="shrink-0 text-caption text-ink-2">歌单第 {item.setlistMatch.position} 首</span>
              ) : null}
              {index === currentIndex ? <SpeakerWave size={17} className="shrink-0" /> : null}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
```

说明：
- `InsetGroupQueue` 是本文件内的局部组件，保持 `screen.getByText("播放队列")` 与队列按钮可访问名。
- 原「歌单第 N 首」在队列行内为独立文本；播放页测试 `within(article).getByText(/歌单第 1 首 · 秋酿/)` 依赖曲名副行（`setlistMatchLabel` 输出 `歌单第 1 首 · 秋酿`），已保留在副行；队列内额外文本为 `歌单第 1 首`，不会冲突（正则带 ` · 秋酿`）。
- `B站 链接` 文本去掉 `↗`，改由 `ArrowUpRight` 图标承担；可访问名仍匹配 `/在 B站 看原视频/`。

- [ ] **Step 4: 跑测试与回归**

Run:
`pnpm --filter web exec vitest run src/__tests__/playerPage.test.tsx src/__tests__/lyricsPanel.test.tsx src/__tests__/miniPlayer.test.tsx`
Expected: PASS。`lyricsPanel` 的 `expect(second.className).toContain("text-accent")` 仍成立，因为活动行类名是 `text-accent-text`（包含子串）。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/routes/PlayerPage.tsx apps/web/src/__tests__/playerPage.test.tsx
git commit -m "feat(web): 播放页双端布局与 Apple 播放控件"
```

---

### Task 10: 我的贡献 ContributionsPage

**Files:**
- Modify: `apps/web/src/routes/ContributionsPage.tsx`
- Test: Modify `apps/web/src/__tests__/contributionsPage.test.tsx`（追加徽章语义断言）

**Interfaces:**
- Consumes: Task 5 `PageHeader`；Task 3 `Button`、`Badge`、`InsetGroup`；`STATUS_LABELS` 映射保持。
- Produces: 状态徽章 `data-tone` 映射 `pr_open→info`、`merged→success`、`published→neutral`、`closed→danger`；所有既有文案/按钮名不变。

- [ ] **Step 1: 写失败测试**

在 `contributionsPage.test.tsx` 的 `renders status labels and marks merged contributions published` 用例追加：

```tsx
expect(screen.getByText("进行中").closest("[data-tone]")).toHaveAttribute("data-tone", "info");
expect(screen.getByText("已发布").closest("[data-tone]")).toHaveAttribute("data-tone", "neutral");
expect(screen.getByText("已关闭").closest("[data-tone]")).toHaveAttribute("data-tone", "danger");
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionsPage.test.tsx`
Expected: FAIL —— 旧徽章是 `span.rounded.bg-line`，无 `data-tone`。

- [ ] **Step 3: 重写返回 JSX**

保留组件逻辑（useEffect / handleRefresh / STATUS_LABELS）。新增导入：

```tsx
import { Link } from "react-router";
import { PageHeader } from "../components/PageHeader";
import { Badge, type BadgeTone } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
```

在 `STATUS_LABELS` 后新增：

```ts
const STATUS_TONES: Record<string, BadgeTone> = {
  pr_open: "info",
  merged: "success",
  published: "neutral",
  closed: "danger",
};
```

把 `return` 块整体替换为：

```tsx
  return (
    <article className="space-y-4">
      <PageHeader
        title="我的贡献"
        actions={
          <div className="flex justify-end">
            <Button variant="plain" disabled={busy} onClick={() => void handleRefresh()}>
              {busy ? "刷新中…" : "刷新状态"}
            </Button>
          </div>
        }
      />
      {notice ? (
        <p role="alert" className="px-1 text-footnote text-danger">
          {notice}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title="还没有贡献记录" hint="在演出详情页提交资料修正或视频补充后会显示在这里" />
      ) : (
        <InsetGroup>
          {rows.map((row) => (
            <div key={row.id} className="space-y-1 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-headline text-ink">{row.title}</p>
                <Badge tone={STATUS_TONES[row.status] ?? "neutral"}>
                  {STATUS_LABELS[row.status] ?? row.status}
                </Badge>
              </div>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-footnote text-ink-2">
                <span className="tabular">
                  {row.channel === "github" ? "GitHub 署名" : "无账号代提交"} ·{" "}
                  {new Date(row.createdAt).toISOString().slice(0, 10)}
                </span>
                <a href={row.prUrl} target="_blank" rel="noreferrer" className="text-accent-text">
                  PR #{row.prNumber}
                </a>
                <Link to={`/events/${row.recordId}`} className="text-accent-text">
                  查看演出
                </Link>
              </p>
            </div>
          ))}
        </InsetGroup>
      )}
    </article>
  );
```

注意：`InsetGroup` 的行分隔依赖 `[&>*+*]:hairline-t`，所以行容器必须是直接子元素（当前为 `div`）。`Loading` 分支 `<p className="text-sm text-ink-2">加载中…</p>` 保留，可把 `text-sm` 改为 `text-subhead`。

- [ ] **Step 4: 跑测试与回归**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionsPage.test.tsx src/__tests__/app.smoke.test.tsx`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/routes/ContributionsPage.tsx apps/web/src/__tests__/contributionsPage.test.tsx
git commit -m "feat(web): 我的贡献页换装状态徽章列表"
```

---

### Task 11: 设置页 SettingsPage

**Files:**
- Modify: `apps/web/src/routes/SettingsPage.tsx`（替换 JSX 返回块，逻辑与键盘处理不动）
- Test: Modify `apps/web/src/__tests__/settingsPage.test.tsx`（checkbox → switch；触摸目标断言；新增 5 分组断言）

**Interfaces:**
- Consumes: Task 5 `PageHeader`；Task 3 `Button`、`Switch`、`InsetGroup`；Task 2 图标（可选）。
- Produces: 5 个 `InsetGroup`（外观 / 资料库 / 歌词与隐私 / 存储与离线 / 关于）；主题 radiogroup 仍为 `role="radio"` + roving tabindex + 方向键/Home/End；两个开关 `role="switch"`，可访问名不变。

- [ ] **Step 1: 更新测试（先失败）**

在 `settingsPage.test.tsx`：

1. `persists the wake lock toggle` 用例中的 `screen.getByRole("checkbox", { name: /歌词页保持屏幕常亮/ })` 改为 `screen.getByRole("switch", { name: /歌词页保持屏幕常亮/ })`。
2. `persists the Wi-Fi auto-cache toggle` 用例中的 `screen.getByRole("checkbox", { name: /仅在 Wi-Fi 下自动缓存/ })` 改为 `screen.getByRole("switch", { name: /仅在 Wi-Fi 下自动缓存/ })`。
3. 把 `keeps the cookie input and wake lock row at the 44px touch target` 用例整体替换为：

```tsx
  it("keeps the cookie input and switches at the 44px touch target", () => {
    render(<SettingsPage />);
    expect(screen.getByLabelText("B站 Cookie").className).toContain("min-h-11");
    expect(screen.getByRole("switch", { name: /歌词页保持屏幕常亮/ }).className).toContain("h-11");
    expect(screen.getByRole("switch", { name: /仅在 Wi-Fi 下自动缓存/ }).className).toContain("h-11");
  });
```

4. 追加：

```tsx
it("groups settings into the five inset sections", async () => {
  render(<SettingsPage />);
  for (const name of ["外观", "资料库", "歌词与隐私", "存储与离线", "关于"]) {
    expect(await screen.findByRole("heading", { name })).toBeInTheDocument();
  }
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/settingsPage.test.tsx`
Expected: FAIL —— 现存 checkbox 与缺失的分组标题。

- [ ] **Step 3: 替换返回 JSX**

保留组件顶部全部 state/effect/handlers（包括 `onThemeKeyDown`、`themeButtonRefs`、`changeTheme`、Cookie、缓存、开关逻辑）。新增导入：

```tsx
import { PageHeader } from "../components/PageHeader";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
import { Switch } from "../components/ui/Switch";
```

把 `return (...)` 整块替换为：

```tsx
  return (
    <div className="space-y-6">
      <PageHeader title="设置" />
      <InsetGroup title="外观">
        <div className="px-4 py-3">
          <div
            role="radiogroup"
            aria-label="主题"
            className="flex gap-1 rounded-[10px] bg-fill p-1"
            onKeyDown={onThemeKeyDown}
          >
            {THEME_OPTIONS.map((option, index) => (
              <button
                key={option.value}
                ref={(element) => {
                  themeButtonRefs.current[index] = element;
                }}
                type="button"
                role="radio"
                aria-checked={theme === option.value}
                tabIndex={theme === option.value ? 0 : -1}
                onClick={() => changeTheme(option.value)}
                className={`min-h-11 flex-1 whitespace-nowrap rounded-lg px-3 text-subhead ${
                  theme === option.value
                    ? "bg-accent-fill font-semibold text-on-accent"
                    : "text-ink"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {themeMessage !== null ? (
            <p role="alert" className="mt-2 text-footnote text-danger">
              {themeMessage}
            </p>
          ) : null}
        </div>
      </InsetGroup>

      <InsetGroup title="资料库">
        <div className="space-y-2 px-4 py-3 text-subhead">
          <p className="text-ink-2">
            版本：{sync.releaseVersion !== null ? `r${sync.releaseVersion}` : "未同步"} · 上次同步：
            {formatTime(sync.lastSyncedAt)}
          </p>
          {sync.error ? <p className="text-danger">最近错误：{sync.error}</p> : null}
          <Button variant="filled" onClick={() => void checkUpdates(true)} disabled={sync.running}>
            {sync.running ? "检查中…" : "检查更新"}
          </Button>
        </div>
      </InsetGroup>

      <InsetGroup title="歌词与隐私">
        <div className="space-y-3 px-4 py-3 text-subhead">
          <p className="text-ink-2">
            {savedCookie !== null ? `已保存（尾号 ${savedCookie.slice(-4)}）` : "未配置 Cookie"}
          </p>
          <input
            aria-label="B站 Cookie"
            value={cookieInput}
            onChange={(e) => setCookieInput(e.currentTarget.value)}
            placeholder="粘贴 B站 Cookie（需包含 SESSDATA）"
            className="min-h-11 w-full rounded-[10px] bg-fill px-3 py-2 text-body text-ink placeholder:text-ink-2"
          />
          <div className="flex gap-2">
            <Button variant="filled" onClick={() => void saveCookie()}>
              保存 Cookie
            </Button>
            {savedCookie !== null ? (
              <Button variant="destructive" onClick={() => void clearCookie()}>
                清除
              </Button>
            ) : null}
          </div>
          {message !== null ? <p className="text-danger">{message}</p> : null}
          <p className="text-footnote text-ink-2">
            Cookie 仅用于字幕请求，只发送至本站 Worker 的字幕接口（/api/bili/subtitles）；从不随贡献或统计上传；推荐自托管 Worker。
          </p>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="text-body text-ink">歌词页保持屏幕常亮</span>
            <Switch
              checked={wakeLock}
              onChange={(checked) => void toggleWakeLock(checked)}
              aria-label="歌词页保持屏幕常亮"
            />
          </div>
        </div>
      </InsetGroup>

      <InsetGroup title="存储与离线">
        <div className="space-y-3 px-4 py-3 text-subhead">
          <p className="text-ink-2">
            已缓存 {cacheRows.length} 首 · {formatBytes(totalCacheBytes)}
            {storageEstimate !== null
              ? ` · 已用 ${formatBytes(storageEstimate.usage)} / 配额 ${formatBytes(storageEstimate.quota)}`
              : ""}
          </p>
          {overCap ? (
            <p className="text-danger">
              <span aria-hidden="true">●</span> 已超过 1 GB 软上限，建议清理最久未听的缓存。
            </p>
          ) : null}
          {cacheRows.length > 0 ? (
            <Button variant="tinted" onClick={() => void cleanOldest()}>
              一键清理最久未听
            </Button>
          ) : null}
          {groups.length > 0 ? (
            <ul className="divide-y divide-line rounded-[10px] bg-fill">
              {groups.map(([eventId, group]) => (
                <li key={eventId} className="flex min-h-11 items-center gap-3 px-3 py-2">
                  <span className="flex-1 truncate text-body text-ink">{eventTitleOf(eventId)}</span>
                  <span className="tabular shrink-0 text-caption text-ink-2">
                    {group.count} 首 · {formatBytes(group.bytes)}
                  </span>
                  <Button
                    variant="plain"
                    aria-label="删除该场缓存"
                    onClick={() => void removeEventCache(eventId)}
                    className="min-h-11 px-2 text-caption"
                  >
                    删除
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-footnote text-ink-2">还没有缓存任何音频。</p>
          )}
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="text-body text-ink">仅在 Wi-Fi 下自动缓存正在播放的曲目</span>
            <Switch
              checked={autoCacheOnWifi}
              onChange={(checked) => void toggleAutoCache(checked)}
              aria-label="仅在 Wi-Fi 下自动缓存"
            />
          </div>
          {cacheMessage !== null ? <p className="text-danger">{cacheMessage}</p> : null}
          <p className="text-footnote text-ink-2">离线缓存只存音频文件与曲目信息，不上传任何数据。</p>
        </div>
      </InsetGroup>

      <InsetGroup title="关于">
        <div className="space-y-1 px-4 py-3 text-footnote text-ink-2">
          <p>演出资料来自 fddm 公共资料库（CC BY 4.0），整理者：蛋黄猫、Ray。</p>
          <p>B站 视频版权归原作者所有；本应用仅做个人流式收听，不在服务端存储或再分发。</p>
        </div>
      </InsetGroup>
    </div>
  );
```

注意：原来「已缓存 2 首 · 30 B」和「2 首 · 30 B」断言依赖文本连续性——本实现分别位于 `p` 与行内 span，保持 `2 首 · 30 B` 精确文本；「已缓存 2 首」仍由 `p` 提供。主题 radiogroup 的 `aria-label="主题"`、三个 label 文案、roving tabindex 逻辑均未变。

- [ ] **Step 4: 跑测试与回归**

Run: `pnpm --filter web exec vitest run src/__tests__/settingsPage.test.tsx src/__tests__/pages.test.tsx`
Expected: PASS（`pages` 设置页 `版本：r5` 仍在）。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/routes/SettingsPage.tsx apps/web/src/__tests__/settingsPage.test.tsx
git commit -m "feat(web): 设置页五组 inset 布局与开关组件"
```

---

### Task 12: 横幅栈 Offline / Install / Update

**Files:**
- Modify: `apps/web/src/components/OfflineBanner.tsx`、`InstallBanner.tsx`、`UpdateBanner.tsx`
- Test: 回归 `offlineBanner.test.tsx`、`installBanner.test.tsx`、`updateBanner.test.tsx`（无需改断言）

**Interfaces:**
- Consumes: Task 3 `Banner`、`Button`；Task 2 `WifiSlash`。
- Produces: 三个横幅均为 12px 圆角 `bg-surface` inset 卡片；`role="status"`、文案与按钮可访问名逐字不变（`离线模式`、`安装到桌面，离线也能听现场录音`、`安装`、`暂不安装`、`有新版本，`、`点击刷新`）。

- [ ] **Step 1: 先跑旧测试建立基线**

Run: `pnpm --filter web exec vitest run src/__tests__/offlineBanner.test.tsx src/__tests__/installBanner.test.tsx src/__tests__/updateBanner.test.tsx`
Expected: PASS（改造前基线）。

- [ ] **Step 2: 重写三个横幅**

`OfflineBanner.tsx`：

```tsx
import { useOnline } from "../lib/network";
import { WifiSlash } from "./icons";
import { Banner } from "./ui/Banner";

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <Banner role="status" icon={<WifiSlash size={20} />}>
      离线模式
    </Banner>
  );
}
```

`InstallBanner.tsx`：

```tsx
import { useInstallPrompt } from "../lib/installPrompt";
import { Banner } from "./ui/Banner";
import { Button } from "./ui/Button";

export function InstallBanner() {
  const { canInstall, install, dismiss } = useInstallPrompt();
  if (!canInstall) return null;
  return (
    <Banner
      actions={
        <>
          <Button variant="filled" size="compact" onClick={() => void install()}>
            安装
          </Button>
          <Button variant="plain" size="compact" onClick={dismiss} aria-label="暂不安装">
            稍后
          </Button>
        </>
      }
    >
      安装到桌面，离线也能听现场录音
    </Banner>
  );
}
```

`UpdateBanner.tsx`：

```tsx
import { useEffect, useState } from "react";
import { setupServiceWorker, type UpdateHandle } from "../lib/pwa";
import { Banner } from "./ui/Banner";

export function UpdateBanner() {
  const [ready, setReady] = useState(false);
  const [handle, setHandle] = useState<UpdateHandle | null>(null);
  useEffect(() => {
    const next = setupServiceWorker({ onUpdateReady: () => setReady(true) });
    setHandle(next);
    return () => next.dispose();
  }, []);
  if (!ready) return null;
  return (
    <Banner role="status">
      有新版本，
      <button
        type="button"
        onClick={() => handle?.applyUpdate()}
        className="min-h-11 px-1 font-semibold text-accent-text underline"
      >
        点击刷新
      </button>
    </Banner>
  );
}
```

- [ ] **Step 3: 跑回归**

Run: `pnpm --filter web exec vitest run src/__tests__/offlineBanner.test.tsx src/__tests__/installBanner.test.tsx src/__tests__/updateBanner.test.tsx`
Expected: PASS（`role="status"`、按钮名与 localStorage 断言不变）。

- [ ] **Step 4: 提交**

```bash
git add apps/web/src/components/OfflineBanner.tsx apps/web/src/components/InstallBanner.tsx apps/web/src/components/UpdateBanner.tsx
git commit -m "feat(web): 横幅栈换装 inset 卡片"
```

---

### Task 13: 应用图标资产（V3）与 manifest

**Files:**
- Create: `apps/web/public/icons/nexttime-icon.svg`
- Replace: `apps/web/public/icons/icon-192.png`、`icon-512.png`、`apple-touch-icon.png`
- Create: `apps/web/public/icons/maskable-192.png`、`maskable-512.png`
- Modify: `apps/web/vite.config.ts:20-30`
- Test: Modify `apps/web/src/__tests__/manifestIcons.test.ts`

**Interfaces:**
- Consumes: 设计素材 `设计资料/nexttime/proposals/ntp-orange-v3-gradient.svg`（完整内容见下）。
- Produces: manifest `icons` 五项（192/512 any PNG、192/512 maskable PNG、`/icons/nexttime-icon.svg` any）；`theme_color`/`background_color` = `#F2F2F7`。

- [ ] **Step 1: 更新失败测试**

`apps/web/src/__tests__/manifestIcons.test.ts`：

```ts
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
    expect(viteConfig).toContain('background_color: "#F2F2F7"');
    expect(viteConfig).toContain('theme_color: "#F2F2F7"');
    const html = readFileSync(repoFile("../../index.html"), "utf8");
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="mobile-web-app-capable"');
    expect(html).toContain("viewport-fit=cover");
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/manifestIcons.test.ts`
Expected: FAIL —— maskable 文件与 manifest 条目缺失、色值仍旧。

- [ ] **Step 3: 落地 SVG 与 PNG**

创建 `apps/web/public/icons/nexttime-icon.svg`（逐字使用用户 V3 母版）：

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="#FFB84D"/>
<stop offset="1" stop-color="#FF8A00"/>
</linearGradient>
</defs>
<rect width="1024" height="1024" fill="url(#bg)"/>
<path fill="#3E2200" d="M 396 145 C 412 158 428 183 438 202 C 455 203 470 206 485 211 C 503 195 525 183 544 179 C 547 202 546 228 538 250 C 542 267 553 286 562 300 C 570 313 566 326 557 337 C 543 356 522 368 497 376 C 475 383 453 392 453 406 C 453 422 490 439 520 451 C 575 479 609 516 633 561 C 654 603 653 644 633 677 C 616 706 593 724 565 738 C 627 722 686 691 724 647 C 758 608 772 563 765 519 C 758 468 745 428 709 401 C 684 383 655 375 644 360 C 634 347 635 333 645 324 C 655 315 668 314 682 317 C 725 325 763 353 792 391 C 822 431 837 477 835 530 C 834 597 813 657 772 705 C 720 766 641 811 558 823 C 488 834 424 824 366 799 C 309 771 265 725 241 669 C 216 614 200 554 204 505 C 208 453 229 411 263 372 C 285 342 299 314 315 284 C 329 260 343 235 350 211 C 360 179 379 155 392 145 C 393 144 395 144 396 145 Z"/>
</svg>
```

生成 PNG（在 `apps/web` 下执行）：

```bash
rsvg-convert -w 192 -h 192 public/icons/nexttime-icon.svg -o public/icons/icon-192.png
rsvg-convert -w 512 -h 512 public/icons/nexttime-icon.svg -o public/icons/icon-512.png
rsvg-convert -w 180 -h 180 public/icons/nexttime-icon.svg -o public/icons/apple-touch-icon.png
```

生成 maskable（全出血同构图，猫形缩到中心 80% 安全圆内）。在 `/tmp/ntp-maskable.svg` 写入：

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="#FFB84D"/>
<stop offset="1" stop-color="#FF8A00"/>
</linearGradient>
</defs>
<rect width="1024" height="1024" fill="url(#bg)"/>
<g transform="translate(512 512) scale(0.78) translate(-512 -512)">
<path fill="#3E2200" d="M 396 145 C 412 158 428 183 438 202 C 455 203 470 206 485 211 C 503 195 525 183 544 179 C 547 202 546 228 538 250 C 542 267 553 286 562 300 C 570 313 566 326 557 337 C 543 356 522 368 497 376 C 475 383 453 392 453 406 C 453 422 490 439 520 451 C 575 479 609 516 633 561 C 654 603 653 644 633 677 C 616 706 593 724 565 738 C 627 722 686 691 724 647 C 758 608 772 563 765 519 C 758 468 745 428 709 401 C 684 383 655 375 644 360 C 634 347 635 333 645 324 C 655 315 668 314 682 317 C 725 325 763 353 792 391 C 822 431 837 477 835 530 C 834 597 813 657 772 705 C 720 766 641 811 558 823 C 488 834 424 824 366 799 C 309 771 265 725 241 669 C 216 614 200 554 204 505 C 208 453 229 411 263 372 C 285 342 299 314 315 284 C 329 260 343 235 350 211 C 360 179 379 155 392 145 C 393 144 395 144 396 145 Z"/>
</g>
</svg>
```

然后：

```bash
rsvg-convert -w 192 -h 192 /tmp/ntp-maskable.svg -o public/icons/maskable-192.png
rsvg-convert -w 512 -h 512 /tmp/ntp-maskable.svg -o public/icons/maskable-512.png
```

- [ ] **Step 4: 更新 manifest**

`apps/web/vite.config.ts` 的 `manifest` 段：

```ts
        background_color: "#F2F2F7",
        theme_color: "#F2F2F7",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          { src: "/icons/nexttime-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
        ],
```

- [ ] **Step 5: 跑测试与构建抽查**

Run:
`pnpm --filter web exec vitest run src/__tests__/manifestIcons.test.ts`
Expected: PASS。

Run: `pnpm build:web`
Expected: 成功；随后检查 `apps/web/dist/manifest.webmanifest` 含 maskable 与 `#F2F2F7`，`apps/web/dist/sw.js` 预缓存清单含 `maskable-192.png`（可用 `grep -c maskable apps/web/dist/sw.js` 验证 ≥1）。

- [ ] **Step 6: 提交**

```bash
git add apps/web/public/icons apps/web/vite.config.ts apps/web/src/__tests__/manifestIcons.test.ts
git commit -m "feat(web): 更新 V3 应用图标与 maskable manifest"
```

---

### Task 14: 全局清扫、动效核对与全量门禁

**Files:**
- Modify: 残留的 `text-accent`（仅保留图标/装饰）与任何 `font-serif-cn` / emoji / 手写描边卡片调用点
- Test: 全量回归

**Interfaces:**
- Consumes: Task 1-13 全部产出。
- Produces: 门禁全绿的 `m7-apple-restyle` 分支 + 人工验收清单。

- [ ] **Step 1: 全局清扫**

执行并逐条处理：

```bash
grep -rn "font-serif-cn" apps/web/src
grep -rn "bg-accent text-white\|bg-accent text-on-accent" apps/web/src
grep -rn "⏮\|⏸\|▶\|⏭" apps/web/src --include='*.tsx'
grep -rn "text-accent[^-]" apps/web/src --include='*.tsx'
grep -rn "rounded-xl border border-line" apps/web/src --include='*.tsx'
```

要求：
- `font-serif-cn` 0 处；emoji 0 处。
- `bg-accent text-on-accent` 仅允许出现在 `Button.tsx` 的注释之外（理想 0 处；`bg-accent-fill text-on-accent` 才是合法组合）。
- `text-accent` 剩余仅限图标 className（如侧边栏选中图标、TabBar 图标、`border-t-accent` 缓冲环）。文本节点一律 `text-accent-text`。
- `rounded-xl border border-line` 仅允许出现在 `LyricsPanel.tsx` 的降级卡（若仍存在），将其改为 `rounded-xl bg-surface`。

- [ ] **Step 2: 动效核对**

检查并确保：
- 按钮按压：`Button` 与播放页中心键使用 `active:scale-[0.97]`（100ms）。
- 开关：`Switch` 200ms。
- 横幅/MiniPlayer：`Banner` 容器与 MiniPlayer 使用 `rise-in`（250ms）；如 `Banner` 未加动效，在 `Banner.tsx` 根节点 className 里追加 `rise-in`。
- 播放页：`article` 上的 `player-enter`（350ms）。
- 全部被既有 `prefers-reduced-motion` 规则降级，无需新增媒体查询。

- [ ] **Step 3: 全量门禁**

Run: `pnpm lint && pnpm typecheck && pnpm test && pnpm build:web`
Expected: 全部成功；测试数 ≥ 314 且全绿。

- [ ] **Step 4: dist 抽查**

```bash
grep -o "default-src 'self'" apps/web/dist/_headers
grep -c maskable apps/web/dist/manifest.webmanifest
grep -c "maskable-512.png" apps/web/dist/sw.js
```

Expected: CSP 行存在且与 M6 一致；manifest 与 sw 均含 maskable。

- [ ] **Step 5: 人工视觉验收（交付给用户）**

按 spec §12.3 在 375×812 与 1280×800、浅/深/强制三态逐项核对，并向用户提交核对结果；若用户要求截图，可用：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars \
  --force-device-scale-factor=2 --window-size=375,812 --virtual-time-budget=2500 \
  --user-data-dir=/tmp/ntp-m7-chrome --screenshot=/tmp/ntp-m7-mobile.png "http://127.0.0.1:4173/"
```

（先 `pnpm --filter web preview` 启动 4173；桌面用 `--window-size=1280,800`。）

- [ ] **Step 6: 提交清扫结果**

```bash
git add -A apps/web/src
git commit -m "chore(web): M7 全局样式清扫与动效核对"
```

---

## Self-Review（作者自检，已内联修正）

- **Spec 覆盖**：§3 tokens → Task 1；§4 字体/字阶 → Task 1；§5 形状/材质/安全区 → Task 1/5/11；§6 图标与 App icon → Task 2/13；§7 导航 IA → Task 5；§8 页面 → Task 6-11；§9 组件语言 → Task 3/4/5/8/12；§10 动效 → Task 1/14；§11 无障碍 → 贯穿（跳转链接、aria-current、radiogroup、switch、44px、对比三元组）；§12 测试与门禁 → 各任务 + Task 14；§13 迁移与风险 → 全局约束与既有测试回归；§14 DoD → Task 14。
- **占位符**：无 TBD/TODO；所有新组件与重写文件均给出完整代码；对超大文件（ContributionPanel/EventTracks）给出精确替换点与目标类名。
- **类型一致**：`IconProps`、`Button` 变体/尺寸、`Switch.onChange(checked: boolean)`、`BadgeTone`、`Filters`、`PageHeader`/`NavBar` props、`data-testid="mini-player"`/`mobile-tab-bar` 在各任务间一致。
- **已知裁定**：① 事件行日期沿用 `formatEventDate` 点号格式（`2022.07.29`），spec 的 `YYYY-MM-DD` 视为数据字段示意；② 徽章采用「语义色圆点 + ink 文本 + fill 胶囊」而非彩色文字，以满足 12px 文本 4.5:1 与「不独赖颜色」；③ TabBar 选中文字用 `accent-text`（`#A35400`）而非 `#FF9500`，满足小字对比度；④ 桌面标题行通过 portal 注入 `#page-header-slot`，页面单独渲染时回退为移动内联形态，保证既有直渲染测试可用。
