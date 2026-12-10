# NextTimePlayer 设计规范

- 日期：2026-12-10
- 修订：2026-12-11 增补 M5 双通道路径（§8.7–§8.8 及 §2/§10/§12/§13 相关条款），经用户确认
- 状态：已评审（第 1–3 部分经用户逐段确认）
- 数据源：https://github.com/solar-42/fddm（房东的猫乐队公共资料库，发布协议 v3）
- 目标交付：PWA 模式的现场演出音频播放器网站应用

## 1. 概述

### 1.1 目标

基于 fddm 公共资料库构建一个免登录的 PWA 现场演出音频播放器：

1. 下载并增量更新资料库数据（全量快照 + 增量包，本地持久化，离线可浏览）。
2. 快速定位每场现场演出（搜索 + 时间轴 + 多维筛选）。
3. 展示演出信息与歌单。
4. 从演出关联的 B站 视频中提取**纯音频流**播放（无需登录）；视频含字幕时以字幕作为歌词显示（用户可自备 B站 Cookie）。
5. 用户可在网页内发起对 fddm 仓库的 PR：纠错资料、推荐新视频链接。

### 1.2 成功标准

- 首次打开 ≤ 3 次网络往返完成资料库同步（latest → manifest → snapshot），二次启动走增量或跳过。
- 任意有 B站 链接的演出可在 2 次点击内开始播放；多链接、多分P 场景下「整场播放」连续可用。
- 已缓存内容在飞行模式下完整可用（外壳、资料、歌词、音频）。
- 用户能在一个页面内完成「编辑 → 预览 diff → 提交 PR → 查看状态」全流程。
- 浏览器判定可安装（Android/桌面出现安装提示，iOS 支持「添加到主屏幕」）；WCAG 2.1 AA 基础达标。

### 1.3 调研结论（2026-12-10 实测，作为设计依据）

- 发布资产：`latest.json` 固定入口 `https://github.com/solar-42/fddm/releases/latest/download/latest.json`；`manifest.json`、`snapshot.ndjson.gz`（275KB gz / 1.79MB raw，609 条记录：595 event、13 source、1 artist）、`delta-from-N.ndjson.gz` 均挂在 latest release 上。
- **GitHub Release 资产域名（release-assets.githubusercontent.com）不返回 CORS 头** → 浏览器不能直连下载，同步必须经 Worker 镜像（与 fddm 设计文档「Cloudflare 公共镜像」规划一致）。
- `api.github.com` 返回 `Access-Control-Allow-Origin: *` → 贡献流程可在浏览器直调 REST API（携带用户 token）。
- B站 `x/web-interface/view`：无 Cookie 可用，返回 `cid`、`pages[]`（多分P：cid/page/part/duration）、`title`、`desc`。
- B站 `x/player/playurl?fnval=4048`：无 Cookie 可用，返回 DASH 分轨，其中 `dash.audio[]` 为纯音频（AAC：30216/30232/30280），即「已分离好的音频」；部分老视频仅有 `durl`（mp4 合流）。
- B站 音频 CDN 有 Referer 防盗链：**无 Referer → 403，带 `Referer: https://www.bilibili.com/` → 206**；支持 Range、回显 CORS。浏览器无法设置/伪造 Referer（forbidden header）→ **必须由 Worker 代理转发字节**。签名 URL 约 2 小时过期。
- B站 `x/player/wbi/v2`：字幕轨列表 `subtitle.subtitles[]`（lan/lan_doc/subtitle_url）。**游客身份实测 12/12 近期视频返回空**，AI 字幕需登录态（SESSDATA）→ 字幕即歌词需用户自备 Cookie，并设计降级。
- 现有数据中 545/595 场演出带链接，共 896 个 B站 链接（32 个带 `?p=` 多分P），另有 weibo/douyin/youtube/xiaohongshu 少量外链；`link.kind` 现行数据全为 `other`，但 schema 枚举含 `video`。
- 发布校验算法（可精确复刻于客户端）：
  - `recordHash = sha256_hex( JCS(record) )`（RFC 8785 JSON 规范化，npm `canonicalize` 同款）。
  - `stateHash = sha256_hex( 按 id 升序拼接每行 "id\trecordHash\n" )`。
  - 增量行 = 与基线相比 `recordHash` 变化的**整记录**（含 `kind:"tombstone"` 墓碑记录）；`activeRecordCount` = 非墓碑记录数。
- 仓库贡献要求（CONTRIBUTING.md）：修改既有记录保持 id、`revision` 递增、更新 UTC `updatedAt`、保留 `sources` 与公开依据；删除用同 id 墓碑；「App 自动建 PR 的服务端入口尚未实现」——本项目补齐该入口（M5 起双通道路径：有 GitHub 账号走浏览器直连 + Device Flow；无账号经 Worker 代提交，见 §8.8）。

## 2. 范围与非目标

**范围内**：资料库同步（快照+增量）、演出浏览/搜索/筛选、演出详情与歌单、B站 音频提取播放（含多链接、多分P、整场连播）、字幕歌词（自备 Cookie + 降级）、离线音频/歌词缓存、GitHub Device Flow 贡献 PR（纠错 + 视频链接推荐）、无账号 Worker 代提交、深链接兜底、双主题 PWA。

**非目标（本期不做）**：

- 应用账号体系、任何形式的用户登录（贡献授权仅使用用户自己的 GitHub 身份，属外部授权，不算应用账号；无 GitHub 账号者经 Worker 无状态代提交，bot 名义、内容不落盘，§8.8，仍不建立应用账号）。
- fddm 的私人数据模型（`.nexttime` 双分区包、个人回忆/到场/覆盖层）——本项目不读写该格式。
- 服务端缓存或再分发音频/字幕（离线缓存只存在于用户设备；服务端 `no-store`）。
- 非 B站 平台的音频提取（weibo 等外链只做展示与外跳）。
- 新演出记录的完整创建表单（走 GitHub 深链接兜底）。
- 歌单条目的在线编辑（v1 走深链接；表单只覆盖信息纠错与链接推荐）。
- 拼音/模糊搜索增强、i18n（首版仅中文）。

## 3. 总体架构（方案 A，已确认）

两个部署单元、单仓库 pnpm monorepo：

```
NextTimePlayer/
├── apps/web/                 # React 19 + Vite + TS + Tailwind v4 的 SPA
│   ├── functions/api/[[path]].ts   # Pages Functions → 转接 packages/api 的 Hono 应用（同源 /api/*）
│   ├── src/
│   │   ├── app/              # 路由、布局、Providers
│   │   ├── features/         # catalog / player / lyrics / offline / contribution
│   │   ├── components/       # 通用组件
│   │   ├── lib/              # api client、Dexie、格式化、matching
│   │   ├── sw.ts             # Service Worker（injectManifest，含 Range 切片）
│   │   └── styles/
│   └── vite.config.ts
├── packages/shared/          # zod schema + 类型：channel/manifest/record 子集、API 契约、常量
├── packages/sync/            # 同步引擎纯函数：stateHash、applyDelta、verifySnapshot（浏览器/Node 通用）
├── packages/api/             # Worker 纯逻辑：catalog 镜像、bili 代理、gh 透传（Hono）
├── tests/e2e/                # Playwright
└── .github/workflows/ci.yml
```

- Cloudflare Pages 的 `*.pages.dev` 不支持给独立 Worker 挂路由，因此 API 以 **Pages Functions** 形式同源部署（Worker 运行时）；核心逻辑在 `packages/api`，可无痛迁至独立 Worker + 自定义域。
- 前端始终使用相对路径 `/api/*`，无跨域。
- 数据流总览：

```
GitHub Releases ──(Worker 镜像,服务端拉取)──> PWA /api/catalog/* ──> Dexie(资料库) ──> 列表/搜索/详情
B站 API ──(Worker resolve/playurl)──> 音频签名地址 ──(Worker 加 Referer 转流,Range)──> <audio>
B站 API ──(Worker + 用户Cookie)──> 字幕 JSON ──> 歌词视图/Cache
浏览器 api.github.com（用户 token）──> fork → branch → commit → PR（fddm）
```

## 4. 数据与同步

### 4.1 客户端记录模型

按 fddm record schema（v1 主体，兼容 `schemaVersion: 1|2`）存储**原始记录 JSON**（贡献流程需要原文做 diff）：

```
{ schemaVersion, id(uuid), kind("event"|"source"|"artist"|"tombstone"|...),
  revision(int,>=1), updatedAt(ISO), sources:[{sourceId, locator, fields[]}], data:{...} }
```

UI 消费的 event.data 字段：`title`、`time.date`（YYYY-MM[-DD] 字符串，按原样展示，不做时区换算）、`location.{region,city,venue,address,mode}`、`performanceType`（festival=音乐节 / commercial_gala=商业晚会 / concert=专场）、`originalType`（原文标签）、`setlist[]{position, section, parts[]{title,...}, note}`、`setlistStatus`（partial=部分 / unknown=未知）、`links[]{label,url,kind}`、`status`。

### 4.2 Dexie 表设计

| 表 | 主键/索引 | 说明 |
|---|---|---|
| `records` | `id`；索引 `kind` | 全量原始记录（含墓碑，过滤展示） |
| `syncMeta` | 固定单行 | `datasetId`、`releaseVersion`、`stateSha256`、`lastCheckedAt`、`lastSyncedAt`、`lastError` |
| `settings` | 固定单行 | `theme: "system"\|"light"\|"dark"`、`biliCookie: string\|null`、`audioQuality: "high"\|"low"`、`autoCacheOnWifi: boolean`（默认 true）、`wakeLock: boolean`（默认 false）；GitHub 令牌独立存放（见 8.2，非本表） |
| `audioCache` | 复合 `[bvid+cid]`；索引 `eventId` | `{key, bvid, cid, title, eventId, bytes, cachedAt}` |
| `lyricsCache` | `key(bvid+cid+lan)` | 字幕 JSON `{body:[{from,to,content}]}` + `fetchedAt` |
| `contributions` | 自增 id；索引 `recordId` | `{recordId, branch, prUrl, prNumber, status, createdAt, updatedAt}` |
| `staging` | 同 records 结构 | 同步暂存区（应用完成后切换、清空） |

启动时将 event 记录载入内存，构建查询上下文（按年分组、城市集合、类型集合）与 **Fuse.js 搜索索引**（字段：title、city、venue、歌单曲名展平、year、originalType；threshold 0.35，标题权重最高）。

### 4.3 同步流程（协议 v3）

```
checkSync(force?):
  若 !force 且 now-lastCheckedAt < 30min → 跳过
  ch ← GET /api/catalog/latest                 # channel 文档
  校验 documentType=="channel"、protocolVersion==3、datasetId=="fddm"
  若 ch.releaseVersion == local.releaseVersion → 更新 lastCheckedAt，结束
  m ← GET /api/catalog/manifest
  校验 m.bytes/m.sha256 与 channel.manifest 描述符一致（下载字节级校验）
  若 m.protocolVersion != 3 → 提示「客户端需升级」
  d ← m.deltas 中同时满足 fromVersion==local.releaseVersion 且 fromStateSha256==local.stateSha256 的项
  if d:  bytes ← GET /api/catalog/delta?from=localN&sha256=<d.file.sha256>
         verifyGz(bytes, d.file)                # 长度 + sha256
         rows ← gunzip → NDJSON parse
         校验 rows.length == d.changedRecordCount、行内 id 无重复
         事务一：staging ← records 全量副本，并 upsert(rows by id)
  else:  bytes ← GET /api/catalog/snapshot?sha256=<m.snapshot.sha256>
         verifyGz(bytes, m.snapshot)
         rows ← gunzip → NDJSON parse
         校验 rows.length == m.recordCount、非墓碑数 == m.activeRecordCount
         事务一：staging ← rows 全量重建
  校验 stateHash(staging) == m.stateSha256     # 精确复刻仓库算法（见 4.4）
  事务二：records ← staging；syncMeta 写入 releaseVersion/stateSha256/时间（原子切换）
  失败：保持旧数据可用，记录 lastError，UI 展示可重试
```

- 检查时机：应用启动（节流）+ 设置页手动「检查更新」（force）。
- 全程无登录；不跟踪 main 分支散文件。
- UI 显示数据版本（如「资料库 r5 · 2026-12-05」）与更新结果。

### 4.4 校验算法（与 fddm scripts 一致）

- JCS：RFC 8785 规范化（依赖 `canonicalize` npm 包，浏览器可用）。
- `recordHash(record) = sha256_hex(utf8(JCS(record)))`（`@noble/hashes`）。
- `stateHash(records) = sha256_hex( utf8( 按 id 字典序升序，逐条拼接 `id + "\t" + recordHash + "\n"` ) )`。
- gz 文件校验：字节长度 == descriptor.bytes 且 sha256_hex(gz 字节) == descriptor.sha256。
- 版本链注入防线：channel 描述符 → manifest 字节 → snapshot/delta 字节 → stateHash，四层全部核对后才切换。

### 4.5 Worker catalog 镜像端点

| 端点 | 行为 | 缓存 |
|---|---|---|
| `GET /api/catalog/latest` | 服务端拉 `releases/latest/download/latest.json` | 边缘 60s，ETag 透传 |
| `GET /api/catalog/manifest` | 拉 `releases/latest/download/manifest.json`，校验请求参数 `sha256`（若提供） | 边缘 60s |
| `GET /api/catalog/snapshot?sha256=` | 拉 `releases/latest/download/snapshot.ndjson.gz`，计算 sha256 与参数比对，不符 → 503 | 按 `sha256` 键 **immutable 长期缓存**（内容寻址） |
| `GET /api/catalog/delta?from=N&sha256=` | 同上，拉 `delta-from-N.ndjson.gz` | 按 `sha256` 键 immutable |

所有响应附加 `Access-Control-Allow-Origin: *`、正确的 `Content-Type`。Worker 使用 `caches.default` 做边缘缓存，命中直接返回，未命中则回源后经 `waitUntil` 回填。

## 5. 播放

### 5.1 曲目模型（双模式 + 模糊匹配）

对演出详情页选中的每个 B站 链接调用 `resolve`，返回 `{bvid, title, desc, duration, pages[{cid,page,part,duration}]}`：

- `pages.length == 1` → 该链接 = 1 条曲目，歌名由「视频标题 + 简介」模糊匹配歌单得出。
- `pages.length > 1` → 每个分P = 1 条曲目，标题 = `part`；`part` 为空或匹配失败时用整视频标题+简介辅助。
- 演出的**整场队列** = 所有 B站 链接的曲目合并：按命中歌单 `position` 升序 → 未匹配按（链接序号, 分P序号）追加。
- Track 结构：`{trackKey: bvid+":"+cid, bvid, cid, page, title, duration, eventId, sourceLabel, setlistMatch: {entryId, position, songTitle, isAlternate}|null}`。

**匹配算法（纯函数，可单测）**：

1. `normalize`：NFKC、小写、去除空白与标点符号（Unicode P*/S*，保留 CJK 与字母数字）、去除常见噪声词（「房东的猫」「官方」「完整版」「4K」「1080P」「高码率」）。
2. 语料：视频标题+desc（权重 1.0）、分P标题（权重 1.3）。desc 仅对分P标题为空（或缺失）的页参与匹配——整场简介通常罗列全部歌名，恒并入会让每页互相压分；占位型分P标题（「P1」「完整版」）因此只会落入未匹配队尾。
3. 对歌单每条 `parts[].title` 计算得分：包含关系命中 → 得分 = 归一化歌名长度；否则 Fuse.js 相似度 ≥ 0.6 → 得分 = 相似度 × 长度。取最高分条目。
4. 同一歌单条目被多曲目命中：最佳者保留徽标（「歌单第 N 首 · 曲名」），其余标「另一版本 · 歌单第 N 首」。
5. 匹配只影响徽标与排序，不影响可播放性；匹配不到显示视频/分P原标题。

### 5.2 Worker 转流端点

| 端点 | 参数 | 行为 |
|---|---|---|
| `GET /api/bili/resolve` | `bvid` 或 `url`（支持 b23.tv 短链，服务端跟随重定向；也接受 `?p=` 指定默认页） | 调 `x/web-interface/view`；返回 `{bvid,title,desc,duration,pages[]}`。上游 10 分钟内存缓存 |
| `GET /api/bili/stream` | `bvid`、`cid`、`q=high\|low`、可选 `full=1` | 见下 |
| `GET /api/bili/subtitles` | `bvid`、`cid`；可选头 `X-Bili-Cookie` | 调 `x/player/wbi/v2`，返回 `{subtitles:[{lan,lanDoc,url}]}`；Cookie 仅此端点使用，绝不写入日志 |
| `GET /api/bili/subtitle` | `src`（URL 编码），主机白名单 `*.hdslb.com` | 代理字幕 JSON `{body:[{from,to,content}]}` |

`/api/bili/stream` 细节：

1. 校验参数（`bvid ^BV[0-9A-Za-z]{10}$`、`cid ^\d+$`、`q` 枚举）。
2. 取音频地址：调 `playurl?fnval=4048&fourk=0`；按 `q` 选档（high: 30280→30232→30216；low: 30232→30216）。结果按 `bvid:cid:q` 缓存于 isolate 内存，TTL = min(10min, 签名过期-2min)。
3. 无 `dash` 时回退 `durl[0]`（mp4 合流，`<audio>` 可播其音轨）；URL 为 flv 或非 mp4 → 返回 415，客户端提示外跳 B站。
4. 转发上游请求：附 `Referer: https://www.bilibili.com/`、浏览器 UA；**原样透传客户端 `Range` 头**；`full=1` 时丢弃 Range 请求完整 200 流（供离线缓存）。
5. 响应透传：状态（200/206）、`Content-Range`、`Accept-Ranges`、`Content-Length`、`Content-Type`；附加 `Cache-Control: no-store`；剥离 `Set-Cookie`。
6. 上游返回 403/410（签名过期）→ 失效缓存、重解析一次后重试；仍失败返回 502，错误体 `{error:"upstream_unavailable"}`。

### 5.3 播放器前端

- **单例 `HTMLAudioElement`**（模块级），Zustand store：`queue`、`currentIndex`、`playing`、`position`、`duration`、`buffered`、`error`；操作：`playEvent(eventId, sourceIndex?)`、`playTrack(track)`、`next/prev/seek/stop`。
- `src` 策略：已缓存 → `https://offline.local/audio/{bvid}/{cid}`（SW 切片服务）；未缓存 → `/api/bili/stream?bvid&cid&q=`。
- **Media Session API**：metadata = 曲名（分P名/视频标题）、artist「房东的猫」、album = 演出标题、artwork = 确定性生成的渐变封面（Canvas 按 eventId 生成 dataURL，不依赖 B站 图床防盗链）；handler：play/pause/prev/next/seekto/seekforward/seekbackward。
- 整场连播：`ended` → 下一曲；跨链接/跨分P 无缝切换（换 src 即切）。
- 错误处理：15s 无 `canplay` → 重试一次 → 提示「部分网络或地区可能无法访问，去 B站 看原视频」（附原链接）。`error` 事件同样降级。
- 唤醒锁（可选设置）：歌词页 `navigator.wakeLock`，离开释放。
- 队列持久化：`currentQueue` 快照存内存 + sessionStorage，刷新恢复（音频不自动续播，等用户手势）。

## 6. 歌词（字幕即歌词）

### 6.1 Cookie 设置与隐私

- 设置页输入框粘贴 B站 Cookie 字符串（至少含 `SESSDATA`），保存至本地 IndexedDB `settings`。
- 明示文案：仅用于字幕请求；只发送至 `/api/bili/subtitles` 与 `/api/bili/subtitle`；从不随贡献/统计上传；推荐自托管 Worker。
- 显示时脱敏（仅显示尾部 4 位）；可一键清除。
- CSP：禁第三方脚本、`connect-src` 白名单（同源 `/api` + `api.github.com`），降低本地凭据被 XSS 读取的风险。

### 6.2 获取与渲染

1. 播放开始后静默请求 `/api/bili/subtitles`（携带本地 Cookie 头）。返回轨优先级：`ai-zh` > `zh-CN` > `zh-*` > 第一条。记住用户手动选择（按 bvid+cid）。
2. 拉取 `/api/bili/subtitle?src=` → `body[]` 按 `from` 排序；渲染：当前行高亮 + 上下各带 2 行、自动滚动（`requestAnimationFrame` + transform，不用平滑滚动）、点击行 `seek`。
3. 歌词缓存进 `lyricsCache`（键 bvid+cid+lan），离线可看；手动「刷新字幕」按钮强刷。
4. 长句折行排版，左右留白，衬线字体。

### 6.3 降级路径（游客常态）

- 无字幕轨或请求失败 → 歌词区展示：大字曲名/分P名 + 「本视频分P列表」（可点跳）+ 演出歌单摘要；不显示错误红条，只在顶部轻提示「未获取到字幕」。
- Cookie 失效（返回空）→ 同上，提示语区分「可能需要重新登录 B站 或该视频无字幕」。

## 7. 离线

### 7.1 PWA 外壳

- `vite-plugin-pwa`（injectManifest）：precache 应用外壳（js/css/html/icon），navigation fallback → `index.html`。
- SW 更新：检测到新版本 → 顶部条「有新版本，点击刷新」（播放中不强制 `skipWaiting`）。
- Manifest：`display: standalone`、名称「NextTimePlayer」、主题色双主题适配、图标（自绘音符+猫耳标记，192/512 + maskable）。

### 7.2 音频缓存

- 存储：**Cache Storage**（caches `audio-v1`），键 `https://offline.local/audio/{bvid}/{cid}`；`audioCache` 表登记元数据。
- 手动：曲目行/整场「缓存」按钮 → `fetch('/api/bili/stream?bvid&cid&q=high&full=1')` 流式写入 cache（读 clone 流计算进度）。
- 自动（默认开，仅 Wi-Fi）：`navigator.connection.type === "wifi"` 或无法判定且非 `saveData` 时，播放开始 10s 后后台启动同上的缓存任务；`saveData`/蜂窝网络跳过。
- 播放命中：`<audio src="https://offline.local/audio/...">` → SW 拦截：
  - 解析客户端 `Range`（bytes=start-end），从缓存 Response 的 Blob 切片返回 `206` + `Content-Range`/`Content-Length`/`Accept-Ranges`；无 Range 返回 200 全量。
  - 未命中（缓存被清理）→ 302 到 `/api/bili/stream?...`（换新签名）。
- 删除：设置页与演出页按场/按曲删除；`audioCache` 与 Cache Storage 同事务性删除（先删表项后删 cache，失败重试）。

### 7.3 配额与治理

- 启动后调用 `navigator.storage.persist()` 申请持久化。
- 软上限 1GB：超出时设置页红点提示，提供「一键清理最久未听」（按 `audioCache.cachedAt` LRU）。
- 设置页显示 `navigator.storage.estimate()` 用量与分场明细。

### 7.4 离线状态矩阵

| 内容 | 离线可用条件 | 未就绪表现 |
|---|---|---|
| 应用外壳 | 首次访问后 | — |
| 资料库 | 首次同步后 | 首屏引导「需要联网完成资料同步」 |
| 演出详情/歌单 | 同资料库 | — |
| 歌词 | 播放过该曲（自动缓存） | 显示降级信息 |
| 音频 | 手动缓存或 Wi-Fi 自动缓存 | 曲目灰化 + 「需联网」徽标，点击提示 |
| 贡献 | 永远需要在线 | 入口禁用并说明 |

## 8. 贡献（Device Flow + PR）

### 8.1 一次性准备（部署文档收录）

1. GitHub → Settings → Developer settings → OAuth Apps → New：名称 `NextTimePlayer`，勾选 **Enable Device Flow**，无需 client secret。
2. `client_id` 写入构建环境变量 `VITE_GITHUB_CLIENT_ID`。
3. scope 固定 `public_repo`。

### 8.2 授权链路

1. 「连接 GitHub」→ `POST /api/gh/device-code`（Worker 透传 `github.com/login/device/code`，`Accept: application/json`）→ 返回 `{device_code, user_code, verification_uri, interval, expires_in}`。
2. UI 显示 8 位码 + 「复制并打开」跳转 `https://github.com/login/device`。
3. 按 `interval` 轮询 `POST /api/gh/device-token`（透传 `login/oauth/access_token`），处理 `authorization_pending` / `slow_down` / `expired_token`。
4. 令牌默认存 `sessionStorage`；用户勾选「记住」存 `localStorage`（明示风险）。仅用于 `api.github.com`。
5. 拉取 `GET /user` 显示操作身份；「断开」清除令牌。

### 8.3 贡献场景与字段白名单（v1）

**场景 A · 信息纠错/补充**（编辑表单，字段白名单）：

- `data.title`、`data.time.date`、`data.location.{city,region,venue,address}`。
- 表单要求必填「修改说明与来源」（≥10 字；可附 https 链接作为佐证）。
- 歌单（setlist）修改不在表单内 → 深链接兜底。

**场景 B · 推荐视频链接**：

- 追加 `data.links[]` 项：`{label, url, kind}`；URL 必须 `^https://` 且属白名单平台（bilibili.com、b23.tv 先解析为 BV 再规范化存 bilibili.com 链接）；kind：B站 → `"video"`，其他平台 → `"other"`。
- `label` 默认取 resolve 得到的视频标题（可编辑）。

**两类场景共同规则**（对齐 CONTRIBUTING.md 与 record schema）：

- 修改后的记录：`revision + 1`；`updatedAt` = 提交时刻 UTC ISO；`id`/`kind`/`schemaVersion` 不变；既有 `sources` 全部保留。
- 追加一条新 source：
  - 场景 B：`{title: 视频标题或「用户提交」, sourceType: "platform", url: 视频链接, retrievedAt: now, contentAsOf: null, licenseNotice: null, artifactSha256: null}`。
  - 场景 A：`{title: "用户提交修正", sourceType: "community", url: 佐证链接|null, retrievedAt: now, contentAsOf: null, licenseNotice: null, artifactSha256: null}`。
- event.sources 追加 `{sourceId: 新uuidv4, locator: 说明文本, fields: ["/data/title", ...变更指针]}`。
- 前端 zod 预校验（record 外壳 + 白名单字段 + link/source 定义）；CI `validate.yml` 为权威。

### 8.4 PR 生成（浏览器直调 api.github.com）

前置：已有 token；对 fork 内文件操作。

```
1. GET  /repos/solar-42/fddm/contents/data/events/{id}.json?ref=main      → { sha, content }（基线真值）
2. GET  /repos/{me}/fddm            → 404 则 POST /repos/solar-42/fddm/forks，轮询至 ready（≤30s）
3. POST /repos/{me}/fddm/merge-upstream {branch:"main"}                   → 同步 fork 到最新
4. GET  /repos/{me}/fddm/contents/data/events/{id}.json?ref=main          → forkSha（PUT 用）；若 forkSha 与 step1 sha 不一致，回到 step3 重试一次，仍不一致则中止并提示
5. GET  /repos/{me}/fddm/git/ref/heads/main → forkHead；POST /repos/{me}/fddm/git/refs {ref:"refs/heads/contribute/evt-{shortId}-{ts}", sha: forkHead}
6. PUT  /repos/{me}/fddm/contents/data/events/{id}.json
        { message: "资料修正: {title} (r{n}→r{n+1})", content: base64(utf8(newJson)), sha: forkSha, branch }
7. POST /repos/solar-42/fddm/pulls   { title, head: "{me}:{branch}", base: "main", body }
8. GET  /repos/solar-42/fddm/pulls/{number} → mergeable 检查；false 时提示「与最新资料存在冲突，请刷新后重试」并保留编辑内容
```

- PR 标题：场景 A `资料修正：{演出标题}`；场景 B `视频补充：{演出标题}`。
- PR 正文按仓库模板四段（修改 / 来源与权利依据 / 验证 / 声明），复选框勾选情况如实标注：说明「App 内已做 schema 预校验；仓库 CI 将执行完整校验」；「未包含私人数据和未获分发依据的正文」由用户勾选确认。
- **提交前预览**：展示 unified diff（修改前后的记录 JSON）+ 变更摘要；用户确认后才建分支提交。
- 冲突：步骤 1 拿到的 `sha` 在 PUT 时若已被改动 → GitHub 返回 409 → 提示「资料已更新，请刷新当前记录后重新编辑」并自动重拉。
- 重复：`contributions` 表中该 recordId 存在 `pr_open` 状态 → 提示已有进行中的 PR（附链接），仍允许强制新建（二次确认）。
- 状态追踪：「我的贡献」页展示本地记录；「刷新状态」调 `GET /repos/solar-42/fddm/pulls/{number}` 映射 open/merged/closed；merged 后附「等待发布」提示，下一次资料库同步若 `releaseVersion` 前进且本地记录 revision 更新，则标记「已发布」。

### 8.5 深链接兜底（无授权路径）

- 纠错既有记录：「在 GitHub 编辑」→ `https://github.com/solar-42/fddm/edit/main/data/events/{id}.json`。
- 新建记录：`https://github.com/solar-42/fddm/new/main?filename=data/events/{uuid}.json&value={urlencoded JSON 模板}`。
- 不便操作 Git：预填标题正文的 Issue 链接 `https://github.com/solar-42/fddm/issues/new?title=…&body=…`。
- 所有深链接入口在贡献面板底部常驻。

### 8.6 Worker OAuth 透传端点

| 端点 | 请求体 | 透传目标 |
|---|---|---|
| `POST /api/gh/device-code` | `{client_id, scope}` | `https://github.com/login/device/code` |
| `POST /api/gh/device-token` | `{client_id, device_code, grant_type:"urn:ietf:params:oauth:grant-type:device_code"}` | `https://github.com/login/oauth/access_token` |

无任何 secret；两端点限流（每 IP 20 次/分钟）；响应原样返回并附 CORS 头。

### 8.7 PR 创建代理（大陆网络容错，方案 2）

`api.github.com` 在大陆网络下可达性不稳定（§1.3 的 CORS 可行 ≠ 网络可达）。v1 采用最小代理策略：

- device-code / device-token 已为 Worker 透传（§8.6），不受影响。
- **PR 创建**（§8.4 步骤 7 `POST /repos/solar-42/fddm/pulls`）改经 `POST /api/gh/pulls` 透传：请求体 `{title, head, base, body}`，`Authorization: Bearer <用户 token>` 头透传至 `api.github.com`；响应与状态码原样返回。Worker 不落盘、不写日志（token 与正文仅内存透传）、`no-store`；限流并入 `/api/gh/*` 每 IP 20 次/分钟。
- 其余 API 调用（fork、merge-upstream、git refs、contents、pulls/{n} 状态查询）保持浏览器直连 `api.github.com`；失败按 §9.3「贡献失败」给出可读原因并保留编辑内容，由用户重试。
- CSP `connect-src` 无需为代理变更（`/api/gh/*` 同源）。

### 8.8 无账号代提交（双通道路径）

无 GitHub 账号的用户经 **Worker 工具账号代提交**，与 §8.2–8.4 的署名路径并存：

- **凭据**：GitHub App（部署文档收录）：权限仅 `contents: write` + `pull_requests: write`，仅安装到 `solar-42/fddm`；Worker secrets 存 `GITHUB_APP_ID` 与 `GITHUB_APP_PRIVATE_KEY`（RS256 私有 PEM），按需换安装令牌（≤1h 短期、可随时吊销）。PR 以 App 机器人名义创建，不能绕过仓库 CI 与人工 merge——凭据泄露的最坏后果限于制造 PR 噪音。
- **端点**：`POST /api/gh/contribute`，请求体 `{record, title, body, turnstileToken, statement}`（record = 客户端按 §8.3 规则构造好的新记录 JSON）。Worker 校验与执行：
  1. Turnstile 站点校验（secret `TURNSTILE_SECRET`；前端用构建变量 `VITE_TURNSTILE_SITE_KEY`；站点键未配置的本地/自托管构建跳过校验）；
  2. KV 限流：每 IP 3 次/小时（namespace `RATE_LIMIT`）；
  3. zod 预校验（shared record schema）+ 白名单 diff 校验：拉取 `data/events/{id}.json` 现状，仅允许 §8.3 白名单字段变化、`revision+1`、`id/kind/schemaVersion` 不变、既有 `sources` 保留；
  4. 以安装令牌建分支（`bot/contribute/{id 前 8 位}-{ts}`）、提交（contents API）、开 PR（正文按模板四段 + 「贡献者：{署名|匿名}（未验证）」）；
  5. 返回 `{prUrl, prNumber, branch}`。
- **无状态**：贡献内容不经服务端持久化（不落 KV/日志；限流键仅存 IP 计数），仅经 Worker 透传到 GitHub 公开仓库——§2/§10「服务端不持久化用户数据」的明确豁免。
- **形态约束不变**：场景 A/B、表单、diff 预览、深链兜底、状态追踪与署名路径共用（§8.3–8.5）；两条通道产出的 PR 在「我的贡献」中同样追踪（无账号者按本机记录追踪）。
- **CSP**：为 Turnstile 放行 `https://challenges.cloudflare.com`（script/frame/connect），其余第三方仍禁止。

## 9. UI / UX

### 9.1 信息架构与路由

| 路由 | 页面 |
|---|---|
| `/` | 首页：搜索框、最近演出卡片、筛选入口、数据版本角标、同步状态 |
| `/events` | 时间轴（按年分组）+ 筛选（城市/类型/年份/有无可播视频） |
| `/events/:id` | 详情：信息卡、歌单、视频源列表、播放/缓存操作、贡献入口 |
| `/player` | 全屏播放页（渐变封面 + 歌词/降级视图 + 队列抽屉） |
| `/settings` | 外观三态、Cookie、音质、自动缓存、缓存管理、数据版本与检查更新、关于与署名 |
| `/me/contributions` | 我的贡献与状态 |

全局常驻 MiniPlayer（封面/曲名/播放键/进度条/上下一首），点击进 `/player`。

### 9.2 设计 tokens（双主题）

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#FAF8F5` | `#0B0B0F` |
| `--surface` | `#FFFFFF` | `#16161C` |
| `--text` | `#1C1917` | `#F5F5F4` |
| `--text-secondary` | `#57534E` | `#A8A29E` |
| `--accent` | `#B45309` | `#F59E0B` |
| `--border` | `#E7E5E4` | `#26262E` |

- 圆角：卡片 12px、按钮 pill；间距 4 基数；字号 12/14/16/18/22/28。
- 字体：**不引入外部 Web 字体**（性能与网络可达性）。标题衬线栈 `"Songti SC","STSong","Noto Serif CJK SC","SimSun",serif`，正文系统无衬线栈；与 CSP `font-src 'self'` 一致。
- 主题三态：跟随系统（`prefers-color-scheme`）/ 强制浅 / 强制深，`data-theme` 挂根节点。
- 动效克制：150–200ms ease；遵循 `prefers-reduced-motion`。

### 9.3 状态设计

- 空：搜索无结果（建议关键词）、城市筛选为空、演出无链接（「欢迎通过贡献补充视频链接」CTA）。
- 错误：同步失败（保留旧数据 + 重试）、流失败（重试 + 外跳）、贡献失败（可读原因 + 保留编辑内容）。
- 离线：全局顶部条「离线模式」；未缓存操作按 7.4 矩阵灰化与徽标。
- 加载：骨架屏（列表/详情），播放缓冲用进度环。

### 9.4 可访问性

对比度 AA；全部交互键盘可达且焦点可见；图标按钮 `aria-label`；歌词滚动区域 `aria-live="polite"` 节流；表单错误内联提示；触控目标 ≥44px。

## 10. 安全与隐私

- Worker：严格参数校验；字幕 src 主机白名单；`X-Bili-Cookie` 仅透传至 B站 字幕接口，任何日志剥离；catalog 镜像只允许固定仓库与资产名；gh 透传与代提交端点不落盘、不写日志、`no-store`，代提交限流计数仅存 IP。
- 客户端 CSP：`default-src 'self'`；`connect-src 'self' https://api.github.com https://challenges.cloudflare.com`；`script-src 'self' https://challenges.cloudflare.com`；`frame-src https://challenges.cloudflare.com`；`img-src 'self' data:`；禁内联脚本（Vite 构建产物兼容；`challenges.cloudflare.com` 仅为 Turnstile 放行，其余第三方仍禁止）。
- 贡献 token：最小 scope `public_repo`；默认 `sessionStorage`；断开即清。
- 不在服务端持久化任何用户数据；无分析脚本（首版）。
- 音频与字幕字节仅流经 Worker（`no-store`），不做服务端缓存与再分发。

## 11. 测试策略

- **单测（vitest）**：
  - `packages/sync`：stateHash/recordHash 与官方样例对齐（用真实 snapshot 记录构造 fixture，断言手算哈希）；增量匹配（版本+hash 双条件）；快照/增量校验失败分支；墓碑行应用；暂存→切换原子性（mock Dexie）。
  - 匹配算法：合成用例（含噪声标题、包含关系、相似度兜底、同歌多版本）。
  - Range 切片函数：开闭区间、越界、无 Range、非法头。
- **Worker（@cloudflare/vitest-pool-workers）**：catalog 端点 mock GitHub（含 sha 不匹配 503）；stream 端点 mock 上游（Range 透传、403 重取一次、q 映射、flv 415）；gh 透传参数校验与限流。
- **组件（@testing-library/react）**：搜索输入、筛选、播放控制、贡献表单校验与 diff 预览。
- **E2E（Playwright，拦截 mock /api/*）**：冷启动同步 → 搜索定位 → 打开演出 → 播放队列 → 无字幕降级 → 缓存曲目 → 离线重放 → 贡献表单走到 PR 请求（mock）。
- **人工冒烟清单**（README，真实网络）：真实视频播放/拖动、Device Flow 真授权、对 fork 演练 PR、iOS Safari 离线回放。

## 12. 工程化与部署

- 工具链：Node ≥22（本地 24）、pnpm workspaces、TS strict、ESLint + Prettier、Vitest、Playwright。
- 关键依赖：React 19、React Router（library 模式）、Tailwind CSS v4、Zustand、Dexie 4、Fuse.js、zod、canonicalize、@noble/hashes、Hono、（解压使用浏览器原生 `DecompressionStream("gzip")`，无额外依赖）。
- CI（GitHub Actions）：`lint → typecheck → test → build(web+worker) → e2e(mock)`。
- 部署（文档化步骤）：
  1. Cloudflare Pages 连接仓库：build `pnpm build:web`，输出 `apps/web/dist`，Functions 目录 `apps/web/functions`。
  2. 环境变量 `VITE_GITHUB_CLIENT_ID`、`VITE_TURNSTILE_SITE_KEY`；Worker secrets `GITHUB_APP_ID`、`GITHUB_APP_PRIVATE_KEY`（GitHub App 私钥 PEM，§8.8）、`TURNSTILE_SECRET`；KV namespace 绑定 `RATE_LIMIT`（代提交限流）。
  3. Cloudflare 速率限制规则（推荐）：`/api/bili/stream*` 每 IP 60 次/分钟；`/api/gh/*` 每 IP 20 次/分钟。
  4. 可选自定义域。
- 无其他后端、无数据库、无付费服务。

## 13. 里程碑与验收

| 里程碑 | 内容 | 验收 |
|---|---|---|
| M1 数据层 | 脚手架、shared schema、sync 引擎、catalog 镜像、列表/详情/搜索 | 首次同步成功；二次启动走增量或跳过；篡改包被拒且旧数据可用；搜索命中 ≤100ms |
| M2 播放层 | resolve/stream、曲目模型 v2、播放器、Media Session | 多链多P演出整场连播；Range 拖动正常；锁屏控制可用；错误降级正确 |
| M3 歌词层 | Cookie 设置、字幕轨、歌词视图、降级 | 配 Cookie 的真实视频出词并同步高亮；无 Cookie 优雅降级；歌词离线可看 |
| M4 离线层 | 手动/自动音频缓存、SW Range 切片、缓存管理 | 飞行模式完整播放已缓存整场；配额与 LRU 工作 |
| M5 贡献层 | Device Flow、编辑表单、diff 预览、PR、状态追踪、深链兜底、无账号 Worker 代提交（双通道路径） | fork 演练 PR 成功；无账号代提交演练成功（bot 名义、CI 校验通过）；409 冲突提示正确；深链接可用 |
| M6 打磨 | 双主题、a11y、状态设计、安装引导、部署文档 | Lighthouse installable + PWA 通过；AA 抽查通过；文档完整 |

## 14. 风险与对策

| 风险 | 对策 |
|---|---|
| B站 接口变更 / 强制 WBI 签名 | 代理层薄、逻辑集中；预留 WBI 签名实现位（公开算法，Workers 内可算） |
| CDN 防盗链策略变化 | 已为代理架构，改请求头即可 |
| Worker 滥用 / 超量 | 流端点 `no-store` + Cloudflare 速率限制；增长后升级 Worker Paid（$5/月） |
| 签名 URL 过期导致拖动失败 | 403 自动重解析重试一次（5.2.6） |
| 游客无字幕 | 已设计降级；引导配置 Cookie（6.3） |
| GitHub API 变更 / 限流 | 内容同步不依赖 api.github.com（走镜像）；贡献用用户 token，限流仅影响个人操作 |
| 协议演进（v4+） | `protocolVersion` 显式判断，未知版本提示升级客户端 |
| Cookie 泄露风险 | 本地存储 + CSP + 明示 + 日志剥离 + 推荐自托管 |

## 15. 合规与署名

- 资料库元数据按 **CC BY 4.0** 使用并署名：fddm 仓库与腾讯文档《房东的猫演出现场记录等资料全集》（整理者：蛋黄猫、Ray）。
- B站 视频与字幕版权归原作者/平台；本应用仅个人流式收听与设备内离线，不缓存到服务端、不对外分发。
- 应用内「关于」页展示免责声明与资料库链接；播放页显著提供「在 B站 看原视频」入口。
- 贡献内容遵循 fddm CONTRIBUTING / DATA_POLICY；提交 PR 表示贡献者有权按仓库许可提交相应内容。
