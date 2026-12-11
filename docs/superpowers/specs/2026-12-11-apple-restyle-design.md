# NextTimePlayer Apple 风格系统级重制 — 设计规格（M7）

- 日期：2026-12-11
- 状态：待用户审阅
- 实施基线：`main` @ 97c5838（M6 打磨已合入）
- 功能基准：`docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md`（数据层、播放、歌词、离线、贡献、安全边界全部不变；本规格只改表现层）

## 1. 目标与范围

按 Apple Human Interface Guidelines 将 Web/PWA 界面系统级重制为 Apple 风格，同时覆盖两种形态：

- **手机竖版（< 1024px）**：大标题 + 底部 TabBar（首页 / 时间轴 / 贡献 / 设置）+ MiniPlayer 叠放其上 + 安全区适配。
- **桌面横版（≥ 1024px）**：macOS 风格侧边栏 + 内容区标题行（含页面级控件）+ 宽内容栅格。

**范围**：设计 tokens、字体、图标、导航外壳、全部 6 个页面与公共组件（列表、按钮、输入、横幅、空态、骨架）、动效、无障碍、测试与验收。

**非目标**：

- 不改任何业务逻辑：播放器、同步引擎、歌词、缓存、贡献/PR 流程、Worker API、CSP `_headers`（`img-src 'self' data:` 已覆盖新图标，无需变更）。
- 路由与信息架构不变（`/`、`/events`、`/events/:id`、`/player`、`/me/contributions`、`/settings`）。
- 不引入 UI 组件库、动效库或图标库；无新增运行时依赖。
- 不做完整 Dynamic Type（仅以 rem 字阶 + 浏览器字号缩放近似）。

## 2. 设计原则

1. 语义色优先：底色、文本、分隔线、材质全部使用 Apple 系统语义值；品牌暖色由 systemOrange tint 承载。
2. 对比度优先于观感：`#FF9500` 不能直接作正文/链接色或实心按钮前景，必须经 `accent-text` / `accent-fill` / `on-accent` 三元组换算（见 §3.2）。
3. 克制动效：仅功能性过渡，时长 ≤ 350ms，无持续循环动画。
4. 触控目标 ≥ 44×44px；键盘焦点全程可见。
5. 材质只用于 chrome 层（TabBar / 侧边栏 / 导航条 / MiniPlayer / 工具栏），内容区用纯色。

## 3. 设计 Tokens

全部定义在 `apps/web/src/index.css`；深色 token 保持两份声明（`@media (prefers-color-scheme: dark) :root:not([data-theme="light"])` 与 `:root[data-theme="dark"]`，沿用 M6 裁定），两份必须逐字一致。`@theme inline` 继续做 `--color-*` 映射供 Tailwind 类使用。

### 3.1 颜色

| Token | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--ntp-bg` | `#F2F2F7` systemGroupedBackground | `#000000` | 页面底色 |
| `--ntp-surface` | `#FFFFFF` | `#1C1C1E` | 列表组 / 卡片 / chrome 实底回退 |
| `--ntp-fill` | `rgba(118,118,128,0.12)` | `rgba(118,118,128,0.24)` | 输入框 / 搜索框 / 行按压态填充 |
| `--ntp-ink` | `#000000` | `#FFFFFF` | 主文本 |
| `--ntp-ink-2` | `rgba(60,60,67,0.6)` | `rgba(235,235,245,0.6)` | 次要文本（副标题、组头） |
| `--ntp-ink-3` | `rgba(60,60,67,0.3)` | `rgba(235,235,245,0.3)` | chevron、占位图标 |
| `--ntp-line` | `rgba(60,60,67,0.29)` | `rgba(84,84,88,0.65)` | 分隔线（hairline） |
| `--ntp-accent` | `#FF9500` | `#FF9F0A` | 控件 tint：选中态、图标、进度条、switch 开态 |
| `--ntp-accent-text` | `#A35400` | `#FF9F0A` | 文本链接、焦点环（AA 对比度） |
| `--ntp-accent-fill` | `#A35400` | `#FF9F0A` | 实心按钮底色 |
| `--ntp-on-accent` | `#FFFFFF` | `#1C1917` | 实心按钮文字（浅色白字 ≈5.5:1；深色近黑字 ≈8.5:1） |
| `--ntp-danger` | `#FF3B30` | `#FF453A` | 删除 / 破坏性操作 |
| `--ntp-success` | `#34C759` | `#30D158` | 「已发布/已合并」徽章 |
| `--ntp-info` | `#007AFF` | `#0A84FF` | 「进行中」徽章 |
| `--ntp-bar` | `rgba(242,242,247,0.72)` | `rgba(0,0,0,0.72)` | chrome 层材质底色（配 backdrop-filter） |

### 3.2 关键对比度决策

- 焦点环：`outline: 2px solid var(--ntp-accent-text); outline-offset: 2px`（`#FF9500` 对浅底仅约 1.9:1，不可用作非文本指示）。
- 文本链接一律 `text-accent-text`；`text-accent` 只用于 ≥24px 的图标/装饰或用 `accent-fill` 组合的控件。
- 实心按钮统一 `bg-accent-fill text-on-accent`；禁止任何 `bg-accent text-white` 组合。
- `THEME_COLORS`（theme.ts 的 meta theme-color 同步值）更新为浅色 `#F2F2F7`、深色 `#000000`；`index.html` 两份 meta 同步；manifest `theme_color` 用 `#F2F2F7`、`background_color` 用 `#F2F2F7`。

## 4. 字体与字阶

```css
font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display",
  "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif;
```

- 删除 `--font-serif-cn` 及全部 `font-serif-cn` 使用（宋体退役）。
- 基准 17px（`1.0625rem`），全部字阶以 rem 定义，尊重浏览器字号缩放。
- 通过 Tailwind v4 `@theme` 提供 `--text-*` 工具类（如 `.text-large-title`），行高随字号成对定义：

| 样式 | 字号 / 行高 | 字重 | 用途 |
| --- | --- | --- | --- |
| large-title | 2rem / 2.5625rem | 700 | 页面大标题（仅移动端 Tab 根页） |
| title2 | 1.375rem / 1.75rem | 700 | 桌面页面标题、播放页曲名（桌面） |
| headline | 1.0625rem / 1.375rem | 600 | 行主标题、组内强调 |
| body | 1.0625rem / 1.375rem | 400 | 正文 |
| callout | 1rem / 1.3125rem | 400 | 行副文、搜索框文本 |
| subhead | 0.9375rem / 1.25rem | 400 | 次级说明、空态提示 |
| footnote | 0.8125rem / 1.125rem | 400 | 组头、时间/徽章辅助信息 |
| caption | 0.75rem / 1rem | 400 | 最小说明 |
| caption2 | 0.6875rem / 0.8125rem | 400 | TabBar 标签（10px） |

- 时间、时长、版本号等数字使用 `font-variant-numeric: tabular-nums`。

## 5. 形状、材质与安全区

- **圆角**：控件/输入框 10px；列表组与横幅 12px；封面 16px；胶囊徽章 999px。
- **hairline**：`@media (min-resolution: 2dppx) { border-width: 0.5px }`，分隔线用 `--ntp-line`。
- **材质**：chrome 层统一 `background: var(--ntp-bar); backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: …`；`@supports not (backdrop-filter: blur(1px))` 回退 `--ntp-surface` 实色。
- **安全区**：`index.html` viewport 增加 `viewport-fit=cover`；TabBar 高度 49px + `padding-bottom: env(safe-area-inset-bottom)`；MiniPlayer 高 56px，移动端 `bottom: calc(49px + env(safe-area-inset-bottom))`、桌面 `bottom: 0`；导航条顶部 `padding-top: env(safe-area-inset-top)`（standalone 下生效）。
- **内容底部留白**：= TabBar 49 + MiniPlayer 56 + 安全区 + 16px（无 MiniPlayer 时减去 56）。

## 6. 图标与应用图标

### 6.1 界面图标（`apps/web/src/components/icons.tsx`）

- 自绘 SF Symbols 风格线性 SVG，24×24 网格、`stroke-width: 1.8`、`stroke-linecap/linejoin: round`、`fill: none`；播放控制用 fill 款。统一 `props: { size?: number; className?: string }`，输出 `aria-hidden="true"`。
- 图标清单：`house`、`musicNoteList`、`handRaised`、`gearshape`、`magnifyingglass`、`chevronLeft`、`chevronRight`、`play`、`pause`、`backwardEnd`、`forwardEnd`、`speakerWave`、`arrowUpRight`、`xmarkCircle`、`wifiSlash`、`sync`、`trash`。
- emoji（⏮▶⏸⏭、●）全部移除；可访问名由邻近文字或 `aria-label` 提供。

### 6.2 品牌与应用 icon（用户提供素材，V3 渐变配色）

- 来源：`设计资料/nexttime/nexttime-a-master.svg`（猫形 + 尾巴时间环），按 V3 重绘：背景 `linearGradient #FFB84D → #FF8A00`（左上到右下），猫剪影 `#3E2200`。参考实现：`设计资料/nexttime/proposals/ntp-orange-v3-gradient.svg`。
- 落地（提交到仓库）：
  - `apps/web/public/icons/nexttime-icon.svg`（V3 母版，manifest `any`）；
  - `icon-192.png` / `icon-512.png`（由母版 rsvg-convert 生成，替换 M6 版本）；
  - `maskable-192.png` / `maskable-512.png`（同构图全出血，关键图形位于中心 80% 直径安全圆内）；
  - `apple-touch-icon.png`（180×180，不透明方形，iOS 自动圆角）；
  - manifest `icons` 增加 maskable 条目（`purpose: "maskable"`），保留 SVG `any`。
- 应用内识别：Shell 品牌字左侧 16px 猫剪影（内联 SVG path，`fill: currentColor`，随 tint 着色）。
- 构图与色值以 V3 为准；原始素材目录不入库，仅提交上述产物。

## 7. 导航信息架构

### 7.1 响应式外壳

- 新增 `AppChrome`（`apps/web/src/app/AppChrome.tsx`）：以 `window.matchMedia("(min-width: 1024px)")` 驱动，**条件渲染** Mobile 或 Desktop 单一外壳（同一时刻只有一个 `<nav aria-label="主导航">` 地标）；不得用 CSS 同时渲染两套导航。
- 保留 M6 无障碍骨架：跳转链接「跳到主要内容」、`<main id="main-content" tabIndex={-1}>`、内容区 landmark。
- 横幅栈顺序固定：OfflineBanner → InstallBanner → UpdateBanner。
- **DOM 顺序**：移动端 跳转链接 → 横幅栈 → `main` → MiniPlayer → TabBar；桌面端 跳转链接 → 侧边栏 → 内容列（标题行 → 横幅栈 → `main`）→ MiniPlayer。

### 7.2 手机竖版（< 1024px）

- **TabBar**（`components/MobileTabBar.tsx`）：固定底部，材质；4 项——首页（`house`）、时间轴（`musicNoteList`）、贡献（`handRaised`）、设置（`gearshape`）；图标 24 + caption2 标签；选中项 `--ntp-accent`，未选中 `--ntp-ink-2`；`aria-current="page"`；每项触控区 ≥44×44。
- **MiniPlayer**：固定于 TabBar 上方，材质，高 56px；左 40×40 圆角封面（渐变）、标题 headline、副行 footnote、`backwardEnd / play|pause / forwardEnd` 三键；顶缘 2px 进度细线（`--ntp-accent`）。`/player` 路由隐藏。
- **大标题**：Tab 根页顶部 large-title —— 首页「NextTimePlayer」、时间轴「时间轴」、贡献「我的贡献」、设置「设置」；不做滚动折叠动画。
- **二级页导航条**（`components/NavBar.tsx`）：材质、高 44 + 顶部安全区；左 `chevronLeft` + 上级标题（演出详情为「时间轴」），中/左内联标题 headline；TabBar 保留。
- **播放页**：全屏（隐藏 TabBar 与 MiniPlayer），导航条仅 `chevronLeft`「返回演出」；底部控件吃满安全区。
- 搜索框只出现在首页大标题下方。

### 7.3 桌面横版（≥ 1024px）

- **侧边栏**（`components/DesktopSidebar.tsx`）：宽 240px、材质、贴左满高；顶部品牌行（16px 猫剪影 + 「NextTimePlayer」headline）；导航 4 项（图标 + body 文本，行高 36、圆角 8，选中为 `--ntp-fill` 胶囊 + ink 主色 + tint 图标）；底部同步状态 footnote（「同步中…」/「资料库 rN」/「未同步」）。`aria-current="page"`。
- **内容区**：`max-w-[840px]` 居中（`/player` 用 `max-w-[1040px]`）；页面标题行：title2 标题 + 右侧页面级控件（首页=搜索框 300px；时间轴=筛选控件；贡献=刷新按钮；设置=无）。
- **横幅栈**：内容区顶部 inset 卡片（12 圆角），不再通栏。
- **MiniPlayer**：贴底通栏材质，内层对齐 840px 栅格。
- **播放页**：双栏——左 320px 封面 + 右信息/歌词/队列，整体居中 1040px。

## 8. 页面明细

| 路由 | 页面 | 内容与结构 |
| --- | --- | --- |
| `/` | 首页 | 大标题「NextTimePlayer」；搜索框；内联同步错误提示（`--ntp-danger`）；「最近演出」组头 + 6 条 `EventRow`；空态/骨架沿用 M6 门控逻辑 |
| `/events` | 时间轴 | 大标题「时间轴」；筛选 inset 行（城市 select、类型 select、仅 B站 switch）；年份组头（footnote）+ `EventRow` 列表 |
| `/events/:id` | 演出详情 | NavBar「← 时间轴」+ 标题；头部（标题 title2；日期·类型·原始类型 footnote；地点）；inset 分组：歌单（`SetlistPanel` 行式化）、现场视频（链接行 + 「播放整场」filled 按钮）、资料修正（`ContributionPanel` 行式化）、分P（`EventTracks` 行式化）；底部 footnote「记录 revision N · 更新于 YYYY-MM-DD」 |
| `/player` | 播放页 | 全屏；封面 280px（移动）/320px（桌面）；曲名 title2 + 来源副行 footnote；缓冲旋转环（M6 逻辑不变，tint 着色）；`LyricsPanel` inset 卡片；进度条（原生 range，tint 强调色）+ 时间（tabular-nums）；三键控制：两侧 44px plain、中间 64px 圆形 filled；错误卡片（danger + 重试 tinted）；「在 B站 看原视频 ↗」plain 链接；播放队列 inset 列表（当前行 tint + `speakerWave`） |
| `/me/contributions` | 我的贡献 | 大标题「我的贡献」；刷新按钮（桌面在标题行、移动在标题下右侧）；状态徽章（`pr_open` 进行中=info 蓝、`merged` 已合并·等待发布=success 绿、`published` 已发布=neutral 灰、`closed` 已关闭=danger 红，文案不变、全部带文字）；刷新失败提示 `role="alert"` + danger 文本；行：标题 + 次级行（渠道 · 日期 · PR # · 查看演出）；空态 |
| `/settings` | 设置 | 大标题「设置」；5 个 inset 分组：外观（radiogroup「跟随系统/浅色/深色」，selected 为 `accent-fill`+`on-accent` 胶囊）、资料库（版本/时间/检查更新 filled）、歌词与隐私（Cookie 已存/未存、输入框、保存 filled、清除 destructive、常亮 switch、隐私说明 footnote）、存储与离线（用量、超限警告、清理最旧 tinted、缓存分组行 + 删除 destructive、Wi-Fi 自动缓存 switch）、关于（版权/来源 footnote） |

- **EventRow**：`EventCard` 重构为组内行——主行 headline 标题（单行截断）+ 副行 footnote「YYYY-MM-DD · 类型 · 城市 · 场馆」（截断）+ `chevronRight`；整行可点，hover/按压用 `--ntp-fill`。
- **横幅**：Offline「离线模式」（wifiSlash 图标）、Install「安装到桌面，离线也能听现场录音」（按钮「安装」filled /「稍后」plain，`aria-label="暂不安装"`）、Update 保持既有文案与逻辑；三者在移动端位于内容顶部（chrome 之下），桌面端为内容区 inset 卡片；`role="status"` 保留。

## 9. 组件语言

新增/重构（`apps/web/src/components/`）：

| 组件 | 说明 |
| --- | --- |
| `ui/Button.tsx` | `variant: "filled" \| "tinted" \| "plain" \| "destructive"`、`size: "default"(44) \| "compact"(36，仅桌面标题行)`；filled=`accent-fill`+`on-accent`，tinted=`accent` 12% 底+`accent-text`，plain=`accent-text`，destructive=`danger`；统一 10px 圆角、headline 字重；`disabled:opacity-50`（沿用） |
| `ui/InsetGroup.tsx` | 组容器：12px 圆角 `surface`、可选组头（footnote `ink-2`）、内部 hairline 分隔（行间、首尾无） |
| `ui/ListRow.tsx` | 行：min-h 44、12/16 padding、主副文本槽、右槽（值/chevron/控件）、可选 `as` 语义（button/Link 由调用处决定包壳） |
| `ui/Switch.tsx` | `<button role="switch" aria-checked>`（空格/回车切换）；51×31 轨道、27 圆钮、200ms；开态 `accent`，关态 `fill` |
| `ui/SearchField.tsx` | 36px 视觉高（外层 44 命中区）、10px 圆角、`fill` 底、放大镜前缀、聚焦时 xmark 清除；`aria-label` 沿用「搜索演出」 |
| `ui/SelectField.tsx` | 原生 `<select>` 样式化：透明背景、右对齐、自绘 chevron；保留「按城市筛选」「按类型筛选」可访问名 |
| `ui/Badge.tsx` | 胶囊、caption 字号；色调 `info / success / danger / neutral`；必须含文字 |
| `ui/Banner.tsx` | 12px 圆角 inset 卡片、图标 + 文案 + 右操作；`role="status"` 由使用处传入 |
| `EmptyState.tsx` | 居中 64px 灰图标 + headline 标题 + subhead 提示；去描边容器 |
| `Skeleton.tsx` | 灰块形状与真实行一致（封面方块 + 两行文字条）；pulse 尊重 `prefers-reduced-motion` |
| `MiniPlayer.tsx` | 按 §7.2/7.3 重写，SVG 图标，进度细线 |
| `icons.tsx` | 见 §6.1 |

- 删除 `EventCard.tsx`（由 `EventRow` 取代）；`Shell.tsx` 由 `AppChrome` 取代；`FilterBar` 改为设置页同款 inset 行形态。
- 页面中不再出现散写的 `bg-accent text-white`、手写边框卡片或 emoji 图标。

## 10. 动效

| 场景 | 时长 | 曲线 | 属性 |
| --- | --- | --- | --- |
| 按钮按压 | 100ms | ease-out | `transform: scale(0.97)` + opacity |
| 开关 | 200ms | ease-out | 轨道颜色 / 圆钮位移 |
| 内容切换 / 淡入 | 150ms | ease-out | opacity |
| 横幅出现/收起、MiniPlayer 显现 | 250ms | ease-out | opacity + translateY(8px→0) |
| 播放页进入 | 350ms | `cubic-bezier(0.32, 0.72, 0, 1)` | translateY(100%→0) + opacity |
| 进度条 | 100ms linear | — | width |

- 全局 `prefers-reduced-motion: reduce` 规则（M6 已存在）继续生效，全部过渡退化为瞬时；不新增其它动画，不做无限循环与视差。

## 11. 无障碍

- 保留并沿用：跳转链接、「跳到主要内容」聚焦 `main`、`main#main-content[tabindex=-1]`、全局焦点环（改用 `accent-text`）、`prefers-reduced-motion`、`role="status"` 的横幅/加载/缓冲、装饰元素 `aria-hidden`。
- 导航：TabBar 与侧边栏 `aria-current="page"`，同一时刻仅一个 `nav[aria-label="主导航"]`。
- 表单：switch `role="switch"` + `aria-checked`；radiogroup 保留方向键 roving tabindex（M6 终审修复成果）；select 保留原生可访问名；input 均有 `aria-label` 或可见 label。
- 对比度：所有文本 ≥ 4.5:1（大字号 ≥ 3:1）；焦点指示 ≥ 3:1（`accent-text` 对 bg/ surface 均达标）；状态徽章文字与底色对比达标且不独赖颜色。
- 触控目标 ≥ 44×44；桌面 hover 态与 `:focus-visible` 等价。

## 12. 测试与验收

### 12.1 自动化测试

沿用 vitest + Testing Library + jsdom/fake-indexeddb；不新增依赖、不写快照测试。新增约 4 组：

1. **Tokens/主题**：扩展 `theme.test.ts` —— meta theme-color 新值（`#F2F2F7`/`#000000`）、data-theme 三态行为不回归；断言 `index.css` 含新 token（读取 CSS 文本做子串断言，参考 headers.test 做法）。
2. **响应式外壳**：stub `window.matchMedia` 返回桌面/移动两态，断言：移动态渲染 TabBar 且无侧边栏；桌面态反向；均含 `aria-current="page"`；MiniPlayer 位于 main 之后、TabBar 之前（DOM 顺序）。
3. **组件语义**：Button 四变体类名/语义；Switch `role="switch"` + 点击/键盘切换；EventRow 文案组成与链接；EmptyState 无描边容器。
4. **页面回归**：设置页 5 分组存在、主题 radiogroup 键盘可用；播放页三键与进度条可操作；贡献页徽章 label 映射。

既有 314 个测试为回归底线：功能断言不改；仅当选择器/文案依赖实现细节时同步更新（如 `getByRole` 名称不变优先）。

### 12.2 门禁

`pnpm lint && pnpm typecheck && pnpm test && pnpm build:web` 全绿；`apps/web/dist` 抽查：`_headers` CSP 不变、manifest 含 any+maskable 图标、PNG 尺寸正确、sw.js 预缓存含新图标。

### 12.3 人工视觉验收（双端 × 双主题）

- 视口 375×812 与 1280×800；`prefers-color-scheme` 浅/深 + 设置页强制三态。
- 核对项：大标题字阶与留白；TabBar/侧边栏选中态与安全区；MiniPlayer 叠放与进度线；事件行/分组分隔线；按钮四变体；switch/输入框；横幅；空态/骨架；播放页双端布局；icon 安装态（manifest 预览）。
- 对比度抽检：正文、链接、filled 按钮、焦点环、badge 在浅/深两套 token 下各取 1 组实测。

## 13. 迁移、兼容与风险

- **M6 功能零回归**：主题三态、离线/安装/更新横幅、骨架屏、缓冲环、无障碍骨架、CSP `_headers`、`offline.local` 缓存回放全部保留；仅更换其视觉实现。
- **主题存储不变**：`ntp.theme` 键与 Dexie `settings.theme` 语义不变；仅 `THEME_COLORS` 值与 CSS token 值更新。
- **PWA 缓存**：新图标进入 Workbox 预缓存；`injectManifest.globPatterns` 现有的 png/svg 模式覆盖新文件，无需改 vite.config。
- 风险与缓解：
  - systemOrange 对比度陷阱 → 已用 `accent-text/fill/on-accent` 三元组消解（§3.2）；
  - `backdrop-filter` 兼容 → `@supports` 回退实色；
  - 双外壳测试依赖 `matchMedia` → jsdom 中 stub（theme.test 已有先例）；
  - 大面积类名/结构替换回归面大 → 以 314 个既有测试 + 4 组新测试 + 双端人工验收兜底；
  - 桌面栅格改变阅读密度 → 内容列 840px、行长 ≤ 90 字符；
  - 图标素材为自有资产，无许可问题；Apple SF Symbols 字体不内嵌，仅自绘同风格。

## 14. 验收清单（Definition of Done）

- [ ] §3 tokens 全部落地，浅/深两套值一致，无 `bg-accent text-white` 残留；
- [ ] 宋体与 emoji 图标清零；全部图标来自 `icons.tsx`；
- [ ] 移动端：TabBar 4 项 + 大标题 + MiniPlayer 叠放 + 安全区；播放页全屏；
- [ ] 桌面端：240px 侧边栏 + 标题行控件 + 840px 栅格（播放页 1040 双栏）；
- [ ] 6 个页面按 §8 完成重构，EventCard 删除、EventRow 复用；
- [ ] Button/Switch/SearchField/SelectField/Badge/Banner/EmptyState/Skeleton 组件化并替换全部调用点；
- [ ] §10 动效时长/曲线落地且 reduced-motion 全量降级；
- [ ] §11 无障碍项全部通过（含对比度实测）；
- [ ] 新图标（SVG + 192/512 + maskable + 180）落地，manifest 与 index.html 同步；
- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build:web` 全绿，dist 抽查通过；
- [ ] 双端 × 双主题人工验收通过，记录截图或核对结果。

## 15. 实施与发布

- 单分支 `m7-apple-restyle` + 独立 worktree；按 writing-plans 产出的任务序列执行（建议分组：tokens/字体 → 图标与 UI 原语 → AppChrome 双外壳 → 页面重构（首页/时间轴/详情）→ 播放页/贡献页/设置页 → 图标资产与 manifest → 动效与验收收尾）。
- 合并/推送 `main` 前需用户新批准；本地合并后在同一结果上跑全量门禁。
