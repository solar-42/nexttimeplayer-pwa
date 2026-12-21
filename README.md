# NextTimePlayer

基于 [fddm](https://github.com/solar-42/fddm)（房东的猫乐队公共资料库）的 PWA 现场演出音频播放器。

免登录使用：同步资料库快照与增量、快速定位演出、浏览歌词歌单、从 B站 视频提取纯音频播放（支持字幕歌词），并可直接在网页内发起对资料库仓库的 PR 纠错与补充。

**在线使用**：<https://live.solar42.cc>

## 状态

M1 数据层已合入 main；M2 播放层、M3 歌词层、M4 离线/PWA 层、M5 贡献层与 M6 打磨已完成，真机冒烟进行中（M1 已于 2026-12-13 完成线上复核，M5 匿名贡献通道已通过，其余见各清单状态）。完整设计规范见 [docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md](docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md)。

- ✅ M3 歌词层：Cookie 设置、字幕轨、歌词视图、降级（2026-12-10）
- ✅ M4 离线层：Service Worker 外壳与音频缓存、存储治理、PWA 更新提示（2026-12-11）
- ✅ M5 贡献层：双通道路径（GitHub 署名 / 无账号 Worker 代提交）、详情页贡献面板、我的贡献（2026-12-11）
- ✅ M6 打磨：双主题三态、无障碍（跳转链接/焦点环/地标/减弱动效）、离线横幅、骨架屏与缓冲环、安装引导与 PNG 图标、CSP 与部署文档（2026-12-11）
- ✅ 部署与配置：<https://live.solar42.cc>（Cloudflare Pages + 自定义域）；GitHub Actions 自动部署（`ci` 通过后自动上线）；GitHub App / Turnstile / OAuth 变量已配置，匿名贡献通道真机验证通过（2026-12-11）
- ✅ B站 提取播放/歌词：《9. B站 家用中转》已配置完成（2026-12-13 复核，线上 `resolve` 返回视频 JSON，音频与歌词正常）。历史背景：B站 风控对 Cloudflare 出口返回 HTTP 412 / `{"code":-412}`（2026-12-12 实测，UA/Referer/游客 Cookie 均无效），故元数据请求须经住宅出口中转；音频字节仍由 Cloudflare 直连 B站 CDN 拉流，不经中转

## 架构概览

- `apps/web` — React 19 + Vite + TS + Tailwind 的 PWA（Cloudflare Pages 部署，`functions/` 提供同源 `/api/*`）
- `packages/api` — Worker 侧逻辑：资料库镜像、B站 音频转流、GitHub OAuth 透传（Hono）；B站 元数据请求经 `BILI_RELAY_BASE` 家用中转
- `apps/relay` — 家用中转（零依赖 Node）：从住宅网络转发 B站 白名单主机请求，绕开 B站 对 Cloudflare 出口的封禁
- `packages/sync` — 资料库同步引擎（快照/增量校验，fddm 发布协议 v3）
- `packages/shared` — zod schema 与共享类型
- `tests/e2e` — Playwright 端到端测试（规划中，目前仅有说明文档）

## 资料与许可

- 本仓库代码采用 [Apache-2.0](LICENSE)。
- 演出元数据来自 fddm 公共资料库（CC BY 4.0），原始整理见腾讯文档《房东的猫演出现场记录等资料全集》（整理者：蛋黄猫、Ray）。
- B站 视频与字幕版权归原作者与平台所有；本应用仅个人流式收听与设备内离线缓存；HLS 音频分片会在 Cloudflare 边缘短暂缓存（最长 1 天）以加速播放，不做持久化存储或再分发。

## 本地开发

```sh
pnpm install
# 终端 A：本地 API（Pages Functions，端口 8788）
pnpm dev:api
# 终端 B：前端（端口 5173，/api 代理到 8788）
pnpm dev
```

本地住宅网络直连 B站 不受风控影响，可不配中转；需验证与生产同构的中转链路时：

```sh
# 终端 C：家用中转（key 任意）
RELAY_KEY=devkey pnpm --filter @nexttimeplayer/relay start
# apps/web/.dev.vars 写入（已在 .gitignore）：
#   BILI_RELAY_BASE=http://127.0.0.1:8789
#   BILI_RELAY_KEY=devkey
```

## M1 验收清单

> 冒烟状态（2026-12-13 线上复核）：`[x]` 表示已有线上实测或真机证据；未勾选项多数已有 vitest 覆盖，但尚未按本节流程人工复测。剩余真机重点：锁屏与控制中心、真机离线音频、Lighthouse 安装审计、署名通道 PR→合并→发布闭环。

- [x] 首次打开：同步栏从「未同步」变为「资料库 rN」，首页出现最近演出（实测 r6、最近演出 6 条）
- [x] 搜索「云烟成雨」「长春」「GIGO」均命中目标演出（实测结果数 20 / 5 / 16，无空态）
- [x] 时间轴按年份分组；筛选控件齐全，城市筛选实测生效（596→1；类型与「仅有 B站 视频」未逐项验证）
- [x] 详情页展示歌单分组、场次信息与视频外链（实测日期/城市/场馆/歌单/B站 外链齐全）
- [x] 设置页显示版本 rN 与上次同步时间（实测 r6、2026/12/13 00:04）
- [x] 「检查更新」手动触发成功（实测点击后发起 `/api/catalog/latest` 200；已是最新时无额外提示）
- [x] 断网且页面已打开时：列表/详情仍可浏览（实测断网刷新首页 6 条、详情页可读并显示离线条；离线操作未逐项验证；离线刷新依赖 Service Worker，属 M4）

## M2 验收清单（人工冒烟，真实网络）

- [ ] 打开含 B站 链接的演出详情，点「播放现场音频」：队列按歌单顺序生成并从第一首开始播放
- [ ] 多链接/多分P 演出：整场连续播放，曲目自动切换
- [ ] 拖动播放页进度条：拖动后继续播放（Network 面板可见 206 响应）
- [ ] 锁屏/控制中心：播放、暂停、上下一首、拖动进度生效（Android Chrome 与 iOS Safari 各验证一次）
- [ ] 错误降级：断网或视频不可播时约 15–30 秒内出现提示，并可「在 B站 看原视频」
- [ ] 刷新页面：播放队列恢复显示（MiniPlayer），但不自动续播
- [ ] 手机浏览：MiniPlayer 不遮挡页面底部内容

> 自动化覆盖（未真机复测）：队列生成/多分P 切歌/看门狗降级/队列恢复/MiniPlayer 布局均有 vitest 用例；锁屏与控制中心、真实网络下的 206 拖动仍需真机验证。

### M3 歌词冒烟（真实网络）

- [x] 设置页保存含 SESSDATA 的真实 Cookie → 播放多P视频 → 歌词出现并随播放高亮，点击行跳转（2026-12-13 用户确认线上音频与歌词正常；高亮/点击行跳转未单独复核）
- [ ] 字幕轨选择记忆：改选其他字幕轨后重进同一曲目，默认仍为该轨
- [ ] 游客/清空 Cookie → 歌词区降级：分P列表 + 歌单摘要 + 轻提示「未获取到字幕」
- [ ] Cookie 失效时提示「可能需要重新登录 B站 或该视频无字幕」
- [ ] 「刷新字幕」强刷生效；DevTools → IndexedDB → lyricsCache 有缓存行
- [ ] 断网重进已缓存曲目：歌词从缓存显示（标注「歌词（缓存）」）
- [ ] 设置页开启屏幕常亮后，/player 播放期间屏幕不熄灭
- 备注：`/api/bili/subtitles` 若 502，多为 WBI 风控/登录态问题（风险表 §14），换视频或稍后重试验证；线上家用中转已按第 9 节配置（2026-12-13 复核 `resolve` 正常），若仍 502 先检查中转 `/__health` 与 tunnel。

## M4 离线与 PWA 冒烟

`pnpm --filter web build && pnpm --filter web preview` 后（SW 只在构建产物生效，dev 下注册失败会被静默忽略）：

- [x] 首次访问 DevTools → Application → Service Workers 显示 activated；断网刷新仍能打开首页（导航回退 `index.html`）。（2026-12-13 线上实测：SW ready + controller，断网刷新渲染首页外壳）
- [ ] 事件详情页「曲目与缓存」→ 缓存一首 → Application → Cache Storage 出现 `audio-v1`，键为 `https://offline.local/audio/{bvid}/{cid}`。
- [ ] 播放该曲：Network 面板可见 `offline.local/audio/...` 请求，状态 206 且带 `Content-Range`。
- [ ] 断网播放已缓存曲目 → 正常出声；未缓存曲目在详情页灰化并显示「需联网」，首页无数据时提示「需要联网完成资料同步」；关闭标签后飞行模式重开 → 详情页「播放现场音频」可直接播放已缓存曲目。
- [ ] 设置页「存储与离线」：显示已缓存首数/字节与浏览器可用空间 estimate；「删除该场缓存」后明细消失；构造超过 1 GB 缓存后出现软上限提示，「一键清理最久未听」按 `cachedAt` 最旧优先删除。
- [ ] 重新 build 部署后刷新页面 → 顶栏出现「有新版本，点击刷新」；点击后新 SW `skipWaiting` 并自动刷新。

> 2026-12-13 线上实测：SW 外壳与离线导航正常（首页/详情断网可打开）；缓存音频 Range、存储上限与清理、更新提示逻辑已有自动化用例，真机离线出声待复测。

## M5 贡献冒烟（真实网络）

- [ ] 无账号通道：详情页修改城市 → 预览显示 diff → 勾选确认 → 提交成功出现 PR 链接；upstream 仓库出现标题 `资料修正：…` 的 PR，四段结构与「贡献者：…（未验证）」完整
- [ ] 署名通道：Device Flow 登录后预览/提交 → PR 的 head 为用户 fork 分支；「我的贡献」出现该 PR；上游合并后点「刷新状态」→「已合并 · 等待发布」
- [ ] 发布闭环：资料库同步到含该修订的版本后，我的贡献自动变为「已发布」
- [x] 视频补充：正常 B站 链接提交成功（2026-12-11 无账号通道 PR #7 实证）
- [x] 视频补充：b23.tv 短链被拒并提示先解析 BV 号（自动化用例覆盖）
- [ ] 并发冲突：预览后直接在 GitHub 修改同一记录 → 提交提示「资料已更新，请刷新当前记录后重新编辑」
- [ ] 重复贡献：同一演出已有进行中 PR 时出现行内二次确认
- [ ] 离线：断网时贡献面板显示「需要联网完成贡献」且按钮禁用
- [ ] 限流：短时间大量提交触发「提交过于频繁，请稍后再试」（KV 未绑定时跳过）

> 2026-12-11 真机验证记录：无账号通道提交成功——upstream 出现 `app/nexttimeplayer-bot` 的 PR #7（标题 `视频补充：…`，分支 `bot/contribute/…`，验证后已关闭），实证 GitHub App（ID/私钥）与 Turnstile（site key + 服务端 secret）配置有效，`视频补充` 的正常 B站 链接提交已确认可用；b23.tv 短链拒绝已由自动化用例覆盖（2026-12-13 复核）；署名通道、发布闭环与其余条目待冒烟。

> 自动化覆盖（未真机）：409 并发冲突、重复贡献二次确认、离线禁用、KV 限流 429，用例见 `packages/shared/src/__tests__/contribution.test.ts`、`apps/web/src/__tests__/contributionSubmit.test.ts`、`apps/web/src/__tests__/contributionPanel.test.tsx`、`packages/api/src/__tests__/ghContribute.test.ts`。

## M6 验收清单（手动，桌面 + 真机各一轮）
- [ ] Lighthouse（Chrome 隐身窗口、https 域名）PWA 可安装为绿色；Manifest 中 192/512 图标均成功加载。
- [ ] 通过页面横幅或浏览器菜单安装为应用；安装完成后横幅不再出现。
- [ ] 系统深浅色切换时跟随生效；设置 → 外观切换浅色/深色后刷新仍保持。
- [x] 断网出现顶部「离线模式」条（2026-12-13 线上实测）
- [x] 恢复网络后离线条消失（2026-12-13 线上实测）
- [ ] 已缓存演出可离线播放
- [ ] 首次加载与直达详情页时显示骨架屏，不再闪「没有符合条件的演出 / 未找到该演出」。
- [ ] 弱网播放时显示缓冲环（「缓冲中…」）。
- [ ] 纯键盘可完成：跳过导航 → 搜索 → 打开演出 → 播放现场音频；焦点环全程可见。
- [x] 线上响应头含 CSP；Turnstile、B站播放、字幕与贡献提交在 CSP 下均正常。（2026-12-13 复核：CSP 头存在，PR #7 / 音频 / 歌词均已实测）

## 部署（Cloudflare Pages）

> 当前生产部署：<https://live.solar42.cc>（项目 `nexttimeplayer-pwa`，自定义域；原生地址 <https://nexttimeplayer-pwa.pages.dev>）。

### 1. 创建 Pages 项目与部署

采用「在 `apps/web` 下构建 + Wrangler 直传产物」的方式（与本仓库 `apps/web/wrangler.toml` 的 `pages_build_output_dir = "./dist"` 一致）：

1. 首次创建项目：Dashboard → Workers & Pages → 创建 Pages 项目；或执行 `pnpm --filter web exec wrangler pages project create nexttimeplayer-pwa`。
2. 构建并部署——必须在 `apps/web` 目录下执行，Wrangler 按当前目录解析 `wrangler.toml`、`functions/` 与 `dist/`，`apps/web/functions/api/[[path]].ts` 会作为 Pages Functions 与静态产物一同上传，`/api/*` 同源路由由此提供：

   ```sh
   cd apps/web
   pnpm build
   pnpm exec wrangler pages deploy dist
   ```

3. 环境变量与密钥在项目 Settings → Variables and Secrets 配置，重新部署后生效（`VITE_` 变量在构建时注入，改动后需重新构建部署）。
4. 部署后冒烟检查（`BASE` 换成部署域名）：

   ```sh
   BASE=https://<你的部署域名>
   curl -sI "$BASE/" | grep -i content-security-policy   # 响应头含 CSP，且包含 media-src 'self' https://offline.local
   curl -s -X POST "$BASE/api/gh/device-code" -H "Content-Type: application/json" -d '{}'   # 应返回 400 JSON（invalid_body）而非 404
   curl -sI "$BASE/manifest.webmanifest"                 # 200，manifest 可取
   curl -sI "$BASE/icons/icon-192.png"                   # 200，image/png（icon-512.png 与 apple-touch-icon.png 同理）
   ```

> 若改用 Dashboard「连接 Git」自动构建：项目根目录须设为 `apps/web`、构建输出目录设为 `dist`，`functions/` 才会落在项目根目录下被识别；本仓库推荐上述 Wrangler 直传方式。

#### 自动部署（GitHub Actions，推荐）

`.github/workflows/deploy.yml`：`main` 推送后 `ci` 通过即自动构建并部署到生产（项目 `nexttimeplayer-pwa`，分支 `main`），无需本地执行 Wrangler；也可在 Actions → deploy → Run workflow 手动触发。

前提配置（一次性）：

1. Cloudflare Dashboard → My Profile → API Tokens → Create Token → 自定义令牌：权限 `Account` · `Cloudflare Pages` · `Edit`，账号资源选当前账号。
2. GitHub 仓库 → Settings → Secrets and variables → Actions → New repository secret：`CLOUDFLARE_API_TOKEN`（账户 ID 已在 workflow 中固定，非机密）。
3. 构建变量（Variables，非 Secrets；未配置时构建仍成功，但对应前端功能关闭）：`VITE_GITHUB_CLIENT_ID`、`VITE_TURNSTILE_SITE_KEY`——直传部署的 `VITE_` 变量在 Actions 构建时注入，Cloudflare 项目 Settings 中的同名变量不参与构建。

### 2. 环境变量与密钥

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `VITE_GITHUB_CLIENT_ID` | 变量（构建时注入） | GitHub OAuth App 的 client id，Device Flow 用；无 client secret |
| `GITHUB_APP_ID` | Secret | 机器人提交用 GitHub App 的 App ID |
| `GITHUB_APP_PRIVATE_KEY` | Secret | GitHub App 私钥（PKCS#8 PEM） |
| `VITE_TURNSTILE_SITE_KEY` | 变量（构建时注入） | Turnstile 站点 key；未配置时前端不展示机器人校验组件 |
| `TURNSTILE_SECRET` | Secret | Turnstile 服务端校验密钥 |
| `BILI_RELAY_BASE` | 变量（运行时） | 家用中转公网地址（如 `https://bili-relay.solar42.cc`）；未配置时 Functions 直连 B站（住宅网络可用，线上会被 412，见第 9 节） |
| `BILI_RELAY_KEY` | Secret | 中转共享密钥，与中转进程的 `RELAY_KEY` 一致 |

> `VITE_` 前缀变量在构建时写入前端产物（GitHub Actions 部署时取自仓库 Variables，见第 1 节自动部署）；其余变量仅 Functions 运行时可见。

### 3. KV 与限流

- KV namespace：绑定变量名 `RATE_LIMIT`，**仅**用于 `/api/gh/contribute`（无账号代提交）的限流计数——每 IP 3 次/小时，键为 `contrib:{ip}`、TTL 3600；KV 未绑定或读写失败时按 fail-open 跳过（不阻塞贡献）。
- `/api/gh/*`：20 次/分钟/IP 为**进程内内存**限流（尽力而为）——多实例不共享、实例重启清零，不走 KV。
- `/api/bili/stream*`：代码层没有限流，需在 Cloudflare 侧配置边缘限流（见下一步）。

### 4. Cloudflare 限流规则（edge，必须手动配置）

`/api/bili/stream*` 的 60 次/分钟/IP（spec §12）没有代码实现，需在 Cloudflare 侧补齐：

1. Dashboard → 你的域名 → Security → WAF → Rate limiting rules → Create rule。
2. 表达式：`(http.request.uri.path matches "^/api/bili/stream")`。
3. 参数：60 requests / 1 minute / per IP；缓解动作 Block（限流触发时返回 429）。
4. 保存后在部署域名上短时间重复请求 stream 接口，确认被拦截。

### 5. GitHub OAuth App（署名路径，spec §8.1）
1. GitHub → Settings → Developer settings → OAuth Apps → New OAuth App。
2. 名称 NextTimePlayer；Homepage URL 填部署域名；Authorization callback URL 可留空（Device Flow 不需要回调）。
3. 创建后进入设置勾选 **Enable Device Flow**；不需要 Client Secret。
4. 将 Client ID 配置为 `VITE_GITHUB_CLIENT_ID`。

### 6. GitHub App（机器人路径）
1. GitHub → Settings → Developer settings → GitHub Apps → New GitHub App。
2. 权限：Repository contents → Read & write；Pull requests → Read & write；Metadata → Read-only。
3. 安装到 `solar-42/fddm` 仓库。
4. 生成私钥（PKCS#8 PEM），配置 `GITHUB_APP_ID` 与 `GITHUB_APP_PRIVATE_KEY`。

### 7. Turnstile

- Cloudflare Dashboard → Turnstile → 添加站点，获取 Site Key 与 Secret Key。
- 未配置 site key（`VITE_TURNSTILE_SITE_KEY`）时前端不展示机器人校验组件：无账号代提交拿不到验证令牌，若服务端已配置 secret 则该通道提交必被拒绝（403 `turnstile_failed`）。
- 服务端仅在配置 `TURNSTILE_SECRET` 时校验 Turnstile 令牌；secret 缺失时 `/api/gh/contribute` 跳过 Turnstile 校验（fail-open）。公网部署必须同时配置 site key 与 secret，否则无账号通道要么不可用、要么不受机器人校验保护。
- 服务端无状态：贡献正文与 Turnstile 令牌不经服务端持久化（不写 KV、不写日志），仅内存透传至 Turnstile 校验接口与 GitHub API；KV 中只有 IP 限流计数键（见第 3 节）。

### 8. 安全边界与响应头
- 用户 B站 Cookie 仅存于浏览器本地 IndexedDB，请求只随 `/api/bili/subtitles` 发往B站；服务端 `no-store`、不落盘、不写日志。配置了家用中转时，该 Cookie 还会经中转进程（用户自有设备）透传至 B站，中转只允许发往 `api.bilibili.com` 且不记录任何请求头。
- GitHub 令牌仅存于 Web Storage（可选持久化），绝不记录日志、绝不写入 IndexedDB。
- 运行时安全头由 `apps/web/public/_headers` 下发（spec §10 CSP）；`vite dev` 不应用 `_headers`，线上验证以响应头为准。

### 9. B站 家用中转（生产必需，已配置）

> 2026-12-13 状态：生产已按本节配置完成（群晖中转 + Cloudflare Tunnel + Pages 变量），线上 `resolve` 实测返回视频 JSON，音频提取与歌词功能正常。以下 2026-12-12 记录保留为部署背景与排障依据。

> 2026-12-12 实测：B站 风控按出口 IP 封禁 Cloudflare Workers——`api.bilibili.com`、`app.bilibili.com`、`api.live.bilibili.com` 均返回 HTTP 412 / `{"code":-412,"message":"request was banned"}`，更换 UA/Referer/游客 Cookie 无效；浏览器直连又因 B站 API 无 CORS（带 `Origin` 直接 403）不可行。因此「播放现场音频 / 歌词」的元数据请求须经住宅网络出口中转；音频字节仍由 Cloudflare 直连 B站 CDN 拉流（该 CDN 对 Workers 可达），不经中转。

`apps/relay` 为零依赖 Node 服务（需 Node ≥ 22），仅转发白名单主机（`api.bilibili.com`、`b23.tv`、`www.bilibili.com`、`*.hdslb.com`），手动逐跳校验重定向，用户 Cookie 只发往 `api.bilibili.com`，不写任何请求日志。

1. 在常开设备上运行中转。**群晖（Container Manager）**：

   - 生成密钥：任意终端执行 `openssl rand -hex 24`，记为 `RELAY_KEY`。
   - File Station 新建 `/docker/ntp-bili-relay/`，上传仓库 `apps/relay/` 下的 `Dockerfile`、`server.mjs`、`docker-compose.yml` 三个文件；编辑 `docker-compose.yml`，把 `<替换为 openssl rand -hex 24 生成的值>` 换成上一步的密钥。
   - Container Manager → 项目 → 新增：项目名称 `ntp-bili-relay`，路径选 `/docker/ntp-bili-relay`，来源选「创建 docker-compose.yml」，下一步 → 完成（首次会拉取 `node:22-alpine` 并构建）。
   - 容器状态变为「运行中/healthy」后，SSH 到群晖执行 `curl -s http://127.0.0.1:8789/__health`，应返回 `{"ok":true}`。

   其他设备裸跑（Node ≥ 22）：`RELAY_KEY=<随机串> node apps/relay/server.mjs`。

2. 把已有的 Cloudflare Tunnel 指向中转（`solar42.cc` 域已在 Cloudflare）：

   - 编辑 cloudflared 配置（如 `~/.cloudflared/config.yml`），在 `ingress` 顶部加入：

     ```yaml
     ingress:
       - hostname: bili-relay.solar42.cc
         service: http://localhost:8789   # cloudflared 跑在 Docker 里时改为 http://<群晖局域网 IP>:8789
       # ……以下为既有规则……
     ```

   - 首次添加该域名需补一条 DNS 路由：`cloudflared tunnel route dns <隧道名> bili-relay.solar42.cc`。
   - 重启 cloudflared（DSM 套件：套件中心停止/启动；Docker：重启容器）。尚无隧道时先 `cloudflared tunnel login && cloudflared tunnel create bili-relay` 再按上面配置。

3. Pages 项目 Settings → Variables and Secrets 增加运行时变量（非构建变量）：`BILI_RELAY_BASE=https://bili-relay.solar42.cc`、`BILI_RELAY_KEY`（Secret，与第 1 步一致）。保存后触发一次部署（Actions → deploy → Run workflow）使生效。

4. 线上验证：

   ```sh
   BASE=https://live.solar42.cc
   curl -s "$BASE/api/bili/resolve?bvid=BV1Md4y1T7VW" | head -c 80   # 返回视频 JSON 而非 502
   ```

   若仍 502：依次检查中转 `/__health` 是否可达、tunnel 是否在跑、`BILI_RELAY_KEY` 与 `RELAY_KEY` 是否一致、设备网络下 `curl` B站 API 是否 412。

   > 群晖上构建失败时的备用方案：在 Mac 本机 `docker build --platform linux/amd64 -t ntp-bili-relay apps/relay && docker save ntp-bili-relay | gzip > ntp-bili-relay.tar.gz`，Container Manager → 映像 → 新增 → 从文件添加（选 `.tar.gz`），再把 compose 中的 `build: .` 改为 `image: ntp-bili-relay:latest` 运行。
