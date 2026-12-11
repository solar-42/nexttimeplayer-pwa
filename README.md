# NextTimePlayer

基于 [fddm](https://github.com/solar-42/fddm)（房东的猫乐队公共资料库）的 PWA 现场演出音频播放器。

免登录使用：同步资料库快照与增量、快速定位演出、浏览歌词歌单、从 B站 视频提取纯音频播放（支持字幕歌词），并可直接在网页内发起对资料库仓库的 PR 纠错与补充。

## 状态

M1 数据层已合入 main；M2 播放层、M3 歌词层、M4 离线/PWA 层与 M5 贡献层已完成，待真机冒烟。完整设计规范见 [docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md](docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md)。

- ✅ M3 歌词层：Cookie 设置、字幕轨、歌词视图、降级（2026-12-10）
- ✅ M4 离线层：Service Worker 外壳与音频缓存、存储治理、PWA 更新提示（2026-12-11）
- ✅ M5 贡献层：双通道路径（GitHub 署名 / 无账号 Worker 代提交）、详情页贡献面板、我的贡献（2026-12-11）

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

## 本地开发

```sh
pnpm install
# 终端 A：本地 API（Pages Functions，端口 8788）
pnpm dev:api
# 终端 B：前端（端口 5173，/api 代理到 8788）
pnpm dev
```

## M1 验收清单

- [ ] 首次打开：同步栏从「未同步」变为「资料库 r5」，首页出现最近演出
- [ ] 搜索「云烟成雨」「长春」「GIGO」均命中目标演出
- [ ] 时间轴按年份分组；筛选城市/类型/仅有 B站 视频生效
- [ ] 详情页展示歌单分组、场次信息与视频外链
- [ ] 设置页显示版本 r5 与上次同步时间；「检查更新」手动触发成功
- [ ] 断网且页面已打开时：列表/详情仍可浏览与操作（数据来自 IndexedDB；离线刷新依赖 Service Worker，属 M4）

## M2 验收清单（人工冒烟，真实网络）

- [ ] 打开含 B站 链接的演出详情，点「播放整场」：队列按歌单顺序生成并从第一首开始播放
- [ ] 多链接/多分P 演出：整场连续播放，曲目自动切换
- [ ] 拖动播放页进度条：拖动后继续播放（Network 面板可见 206 响应）
- [ ] 锁屏/控制中心：播放、暂停、上下一首、拖动进度生效（Android Chrome 与 iOS Safari 各验证一次）
- [ ] 错误降级：断网或视频不可播时约 15–30 秒内出现提示，并可「在 B站 看原视频」
- [ ] 刷新页面：播放队列恢复显示（MiniPlayer），但不自动续播
- [ ] 手机浏览：MiniPlayer 不遮挡页面底部内容

### M3 歌词冒烟（真实网络）

- [ ] 设置页保存含 SESSDATA 的真实 Cookie → 播放多P视频 → 歌词出现并随播放高亮，点击行跳转
- [ ] 字幕轨选择记忆：改选其他字幕轨后重进同一曲目，默认仍为该轨
- [ ] 游客/清空 Cookie → 歌词区降级：分P列表 + 歌单摘要 + 轻提示「未获取到字幕」
- [ ] Cookie 失效时提示「可能需要重新登录 B站 或该视频无字幕」
- [ ] 「刷新字幕」强刷生效；DevTools → IndexedDB → lyricsCache 有缓存行
- [ ] 断网重进已缓存曲目：歌词从缓存显示（标注「歌词（缓存）」）
- [ ] 设置页开启屏幕常亮后，/player 播放期间屏幕不熄灭
- 备注：`/api/bili/subtitles` 若 502，多为 WBI 风控/登录态问题（风险表 §14），换视频或稍后重试验证。

## M4 离线与 PWA 冒烟

`pnpm --filter web build && pnpm --filter web preview` 后（SW 只在构建产物生效，dev 下注册失败会被静默忽略）：

1. 首次访问 DevTools → Application → Service Workers 显示 activated；断网刷新仍能打开首页（导航回退 `index.html`）。
2. 事件详情页「曲目与缓存」→ 缓存一首 → Application → Cache Storage 出现 `audio-v1`，键为 `https://offline.local/audio/{bvid}/{cid}`。
3. 播放该曲：Network 面板可见 `offline.local/audio/...` 请求，状态 206 且带 `Content-Range`。
4. 断网播放已缓存曲目 → 正常出声；未缓存曲目在详情页灰化并显示「需联网」，首页无数据时提示「需要联网完成资料同步」；关闭标签后飞行模式重开 → 详情页「播放整场」可直接播放已缓存曲目。
5. 设置页「存储与离线」：显示已缓存首数/字节与浏览器可用空间 estimate；「删除该场缓存」后明细消失；构造超过 1 GB 缓存后出现软上限提示，「一键清理最久未听」按 `cachedAt` 最旧优先删除。
6. 重新 build 部署后刷新页面 → 顶栏出现「有新版本，点击刷新」；点击后新 SW `skipWaiting` 并自动刷新。

## M5 贡献冒烟（真实网络）

- [ ] 无账号通道：详情页修改城市 → 预览显示 diff → 勾选确认 → 提交成功出现 PR 链接；upstream 仓库出现标题 `资料修正：…` 的 PR，四段结构与「贡献者：…（未验证）」完整
- [ ] 署名通道：Device Flow 登录后预览/提交 → PR 的 head 为用户 fork 分支；「我的贡献」出现该 PR；上游合并后点「刷新状态」→「已合并 · 等待发布」
- [ ] 发布闭环：资料库同步到含该修订的版本后，我的贡献自动变为「已发布」
- [ ] 视频补充：正常 B站 链接提交成功；b23.tv 短链被拒并提示先解析 BV 号
- [ ] 并发冲突：预览后直接在 GitHub 修改同一记录 → 提交提示「资料已更新，请刷新当前记录后重新编辑」
- [ ] 重复贡献：同一演出已有进行中 PR 时出现行内二次确认
- [ ] 离线：断网时贡献面板显示「需要联网完成贡献」且按钮禁用
- [ ] 限流：短时间大量提交触发「提交过于频繁，请稍后再试」（KV 未绑定时跳过）

## M5 部署配置

- **GitHub OAuth App（署名通道，Device Flow）**：注册 OAuth App（无需回调地址），Client ID 写入 Pages 构建期环境变量 `VITE_GITHUB_CLIENT_ID`。
- **GitHub App（无账号通道，服务端代提交）**：创建 GitHub App 并安装到 upstream 仓库，权限 Contents: write + Pull requests: write；配置 Pages 项目 Secrets `GITHUB_APP_ID`、`GITHUB_APP_PRIVATE_KEY`（PKCS8 PEM）。未配置时无账号提交返回 503 并提示使用 GitHub 通道。
- **Cloudflare Turnstile**：site key → Pages 构建期环境变量 `VITE_TURNSTILE_SITE_KEY`；secret → Pages 项目 Secrets 的 `TURNSTILE_SECRET`。两侧独立缺省：未配置即跳过校验（本地/自托管构建可用）。
- **KV 限流**：在 Pages 项目设置中绑定 KV namespace 至 `RATE_LIMIT`；未绑定时跳过限流（fail-open）。
- **安全边界**：所有 `/api/gh/*` 端点无状态透传，不记录、不持久化 GitHub token、设备码与贡献正文；前端 token 仅存 Web Storage（`ntp.github.token`），绝不写入 IndexedDB 或日志。
