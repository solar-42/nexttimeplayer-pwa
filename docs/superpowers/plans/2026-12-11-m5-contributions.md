# M5 贡献层 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 NextTimePlayer 实现双通道贡献层：GitHub 账号用户经 Device Flow 授权后 fork + PR（署名路径），无账号用户经 Worker + GitHub App 工具账号代提交（无账号路径）；两条通道共用编辑表单、白名单校验、unified diff 预览、深链接兜底与「我的贡献」状态追踪。

**Architecture:** 贡献产物固定为**两个文件**（Ruling R1）：`data/sources/{新uuid}.json`（`kind:"source"`，revision 1，携带 §8.3 的富 source 数据）与 `data/events/{id}.json`（revision+1，`sources` 追加一条指向新 source 的 `sourceRef`）——这是 fddm `scripts/lib/catalog.mjs` 的 `validateRecords` 强制交叉引用（`ref(s.sourceId,['source'])`）决定的，单文件 PR 会被 CI 拒绝。记录构造/白名单 diff/一致性校验统一下沉到 `packages/shared/src/contribution.ts`，Web 端与 Worker 端共用同一份逻辑。署名路径的 PR 创建经 `POST /api/gh/pulls` 透传（大陆网络容错，§8.7），其余 GitHub API 浏览器直连；无账号路径 `POST /api/gh/contribute` 由 Worker 用 GitHub App 安装令牌建分支、写两文件、开 PR（§8.8），Turnstile + KV 限流、无状态透传。两条通道的产出都在本机 Dexie `contributions` 表追踪，「我的贡献」页轮询 `GET /repos/solar-42/fddm/pulls/{n}` 映射状态。

**Tech Stack:** Hono 4（typed bindings `Hono<AppBindings>`）、WebCrypto RS256（GitHub App JWT + 安装令牌）、zod 4（shared 记录 schema + API 请求体）、React 19 + React Router 7、Dexie 4（contributions 既有表）、Cloudflare Turnstile + KV `RATE_LIMIT`、vitest（node/jsdom，禁止 fake timers）。

**Spec:** `docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md`（§8 贡献全节、§9.1 路由 `/me/contributions`、§9.3 错误态、§10 安全、§12 部署、§13 M5 验收）

## Global Constraints

以下为 spec §8–§13 的绑定要求，逐条锁定（每个任务的要求都隐含包含本节）：

- **双通道对等**：署名路径（§8.2–8.4）与无账号路径（§8.8）共用场景 A/B、表单、diff 预览、深链兜底、状态追踪；两通道产出 PR 同样入「我的贡献」。
- **场景 A（纠错/补充）** 白名单字段：`data.title`、`data.time.date`、`data.location.{city,region,venue,address}`；「修改说明与来源」必填 ≥10 字，可附 https 佐证链接。歌单修改不进表单（深链兜底）。
- **场景 B（视频链接）**：URL 必须 `^https://`；B站（bilibili.com/b23.tv）先解析为 BV 再规范化为 `https://www.bilibili.com/video/{BV}/`；kind：B站 → `"video"`，其他平台 → `"other"`；label 默认视频标题可编辑。
- **两类场景共同规则**：`revision + 1`；`updatedAt` = 提交时刻 UTC ISO（Z 结尾）；`id`/`kind`/`schemaVersion` 不变；既有 `sources` 全部保留；追加一条新 source（场景 B `sourceType:"platform"`，场景 A `sourceType:"community"`）；event.sources 追加 `{sourceId: 新uuidv4, locator: 说明文本, fields: [变更指针]}`；前端 zod 预校验，CI 为权威。
- **Device Flow**：`client_id` 来自构建变量 `VITE_GITHUB_CLIENT_ID`；scope 固定 `public_repo`；令牌默认 `sessionStorage`，「记住」存 `localStorage`（明示风险）；仅用于 `api.github.com`；`GET /user` 显示操作身份；「断开」清除令牌。
- **Worker 透传端点**（§8.6/§8.7）：`POST /api/gh/device-code`、`POST /api/gh/device-token`（无 secret，每 IP 20 次/分钟，响应原样返回 + CORS）；`POST /api/gh/pulls` 透传 `{title,head,base,body}` + `Authorization: Bearer` 至 `api.github.com`，状态码原样返回。
- **无账号代提交**（§8.8）：GitHub App（仅 `contents: write` + `pull_requests: write`，仅安装 solar-42/fddm，secrets `GITHUB_APP_ID`/`GITHUB_APP_PRIVATE_KEY`）；Turnstile（secret `TURNSTILE_SECRET`，站点键 `VITE_TURNSTILE_SITE_KEY`，未配置的本地/自托管构建跳过校验）；KV `RATE_LIMIT` 每 IP 3 次/小时；zod + 白名单 diff 校验；分支 `bot/contribute/{id前8位}-{ts}`；PR 正文模板四段 + 「贡献者：{署名|匿名}（未验证）」；返回 `{prUrl, prNumber, branch}`。
- **PR 流程**（§8.4）：基线 `sha` → fork（404 则创建，轮询 ≤30s）→ merge-upstream → forkSha 比对（≤1 次重试）→ 建分支 `contribute/evt-{shortId}-{ts}` → 先写 source 再写 event（PUT 带 forkSha）→ `POST /api/gh/pulls` → `GET pulls/{n}` mergeable 检查；409 → 「资料已更新，请刷新当前记录后重新编辑」；mergeable false → 「与最新资料存在冲突，请刷新后重试」；PR 标题 `资料修正：{标题}` / `视频补充：{标题}`；提交前 unified diff 预览 + 变更摘要，确认后才提交；`pr_open` 已存在 → 提示并二次确认。
- **状态追踪**：`contributions` 表映射 open/merged/closed；merged 后「等待发布」；下次同步后本地记录 revision 更新且 `releaseVersion` 前进 → 「已发布」。
- **安全（§10，M3 规则不变）**：gh 透传与代提交端点不落盘、不写日志、`no-store`；token 只在内存透传；服务端不持久化任何用户数据（限流键仅存 IP 计数）；Cookie 规则与 M3 完全一致；**任何新增代码不得记录/存档 GitHub token、device code 或贡献正文**。
- **CSP 说明**：当前代码库尚无 CSP 头（CSP 落地归 M6）；spec §10 的 Turnstile/GitHub 放行清单届时须包含 `https://challenges.cloudflare.com`（script/frame/connect）与 `https://api.github.com`（connect-src）。M5 不新增 CSP 文件。
- **测试纪律**：禁止 fake timers；轮询/节流一律注入短延时参数或用 `vi.waitFor`；TS strict + `noUncheckedIndexedAccess`，新增代码不得使用 `as`/`!`/`@ts-`/`eslint-disable` 绕过（functions 入口的环境类型断言除外，仅 1 处）。
- **UI 纪律**：触控目标 ≥44px（`min-h-11`）；表单错误内联提示；离线时贡献入口按 §9.3 灰化并提示联网；失败保留编辑内容。
- **提交纪律**：中文 conventional commits；每任务独立提交。
- **最终 gate**：`pnpm lint && pnpm typecheck && pnpm test && pnpm build`（仓库根执行）。

## 计划裁决（executor 不得再协商，冲突时以此为准）

- **R1 双文件贡献（核心）**：fddm `validateRecords` 强制 `event.sources[].sourceId` 指向已存在的 `kind:"source"` 记录（`ref(s.sourceId,['source'])`），且 `fields` 指针必须可在 event 内解析。因此每次贡献 = 新建 `data/sources/{uuid}.json` + 修改 `data/events/{id}.json`，两文件同一 PR 同一分支。§8.8 请求体的 `record` 语义扩展为「新 event 记录」，并新增必填字段 `sourceRecord`。代价：若上游未来放宽交叉引用，我们多写一个文件，无功能损失。
- **R2 链接白名单**：按 §8.3 括号定义，B站域名归一化为 `video`；其他 `https://` 链接允许并以 `"other"` 入列（spec「其他平台 → other」条款）；b23.tv 必须在客户端解析后提交，Worker 拒绝未归一化的 b23 链接。
- **R3 代提交 PR 标题前缀**：Worker 仅接受 `^(资料修正|视频补充)：` 开头的标题（防滥用，PR 噪音控制）；与 §8.4 标题格式一致。
- **R4 Turnstile 开关**：`TURNSTILE_SECRET` 未设置 → 跳过站点校验（本地/自托管构建）；前端 `VITE_TURNSTILE_SITE_KEY` 未设置 → 不渲染 widget 且 token 传空串。两侧开关独立，均为部署侧配置。
- **R5 限流实现**：`/api/gh/*` 20 次/分钟用**进程内固定窗口**（每 isolate 生效，测试可注入 `now()`），生产以 §12 的 Cloudflare 速率限制规则为准（双保险）；无账号代提交 3 次/小时用 KV 固定窗口（`contrib:{ip}`，`expirationTtl: 3600`）；KV 未绑定时跳过（仅本地开发）。
- **R6 bot 分支位置**：GitHub App 仅安装到 solar-42/fddm，故 bot 直接在上游仓库建分支（`head` 不带 owner 前缀），署名路径在用户 fork 上建分支（`head: "{login}:{branch}"`）。
- **R7 两条记录规则对齐**：新 source 记录 `revision` 必须为 1（fddm：新记录 revision 必须从 1 开始）；`sourceRecord.updatedAt` 必须与 event 的新 `updatedAt` 完全相等（同一构建时刻，双文件原子语义）；source 记录 `sources: []`（source kind 不要求非空来源）。
- **R8 贡献正文**：PR 正文由客户端统一构建（四段模板 + bot 通道追加 `贡献者：{署名|匿名}（未验证）` 行），Worker 原样透传不做模板校验；Worker 校验长度上限 60000。

## 文件结构总览

| 文件 | 职责 | 任务 |
| --- | --- | --- |
| `packages/shared/src/contribution.ts` | 贡献记录构造/白名单 diff/校验/base64/uuid（Web 与 Worker 共用） | T1 |
| `packages/shared/src/index.ts` | 导出 contribution | T1 |
| `packages/api/src/env.ts` | `ApiEnv` / `AppBindings` / `RateLimitKV` 类型 | T2 |
| `packages/api/src/gh.ts` | `/api/gh/*` 路由：device-code/device-token/pulls/contribute + CORS 预检 + 限流 | T2/T3 |
| `packages/api/src/ghApp.ts` | GitHub App JWT（RS256）+ 安装令牌缓存 + 仓库操作 | T3 |
| `packages/api/src/catalog.ts` | `createApiApp` 返回 `Hono<AppBindings>` + 挂载 gh 路由 | T2 |
| `packages/api/src/bili.ts` | `mountBiliRoutes` 参数类型对齐 `Hono<AppBindings>` | T2 |
| `packages/api/src/index.ts` | 导出 env/gh | T2 |
| `apps/web/functions/api/[[path]].ts` | 把 Pages `context.env` 传入 `app.fetch` | T2 |
| `apps/web/src/lib/contribution/auth.ts` | Device Flow 客户端 + token 存储 + `GET /user` | T4 |
| `apps/web/src/lib/contribution/githubDirect.ts` | 浏览器直连 api.github.com（基线/fork/refs/contents/PR 状态） | T5 |
| `apps/web/src/lib/contribution/prTemplate.ts` | PR 正文四段模板（含 bot 贡献者行） | T5 |
| `apps/web/src/lib/contribution/submitGithub.ts` | 署名路径 §8.4 八步编排 + 409/mergeable 映射 | T5 |
| `apps/web/src/lib/contribution/turnstile.ts` | Turnstile 脚本加载与全局类型 | T6 |
| `apps/web/src/components/TurnstileWidget.tsx` | Turnstile 渲染组件 | T6 |
| `apps/web/src/lib/contribution/submitBot.ts` | `POST /api/gh/contribute` 客户端 | T6 |
| `apps/web/src/lib/contribution/diff.ts` | 行级 LCS diff + 字段标签映射 | T7 |
| `apps/web/src/lib/contribution/store.ts` | Dexie contributions CRUD/状态刷新/发布判定 | T7 |
| `apps/web/src/lib/db.ts` | `ContributionRow` 增补 `channel/title/targetRevision` | T7 |
| `apps/web/src/components/DiffView.tsx` | diff 预览块 | T7 |
| `apps/web/src/components/ContributionPanel.tsx` | 贡献面板：双通道表单/预览/深链/离线 | T7 |
| `apps/web/src/routes/EventDetailPage.tsx` | 挂载 ContributionPanel | T7 |
| `apps/web/src/components/LinkList.tsx` | 空态文案指向贡献面板 | T7 |
| `apps/web/src/routes/ContributionsPage.tsx` | 「我的贡献」页 | T8 |
| `apps/web/src/app/App.tsx` | `/me/contributions` 路由 | T8 |
| `apps/web/src/components/Shell.tsx` | 「我的贡献」导航 | T8 |
| `README.md` | M5 状态/冒烟/部署文档 | T9 |

## 执行说明

- 任务严格按 T1→T9 顺序执行；T1 是全部逻辑的地基（含两个 API 任务共用的校验器），不得跳过或重排。
- T2 的 `/api/gh/*` 与 T3 的 contribute 同文件 `gh.ts`，但 T2 先落地可独立验证的透传端点与基础设施，T3 只叠加 contribute handler 与 ghApp。
- 每任务收尾运行受影响测试 + 对应包 typecheck；T9 运行完整 gate。
- 所有既有测试命令沿用台账惯例：`pnpm --filter <pkg> exec vitest run <file>`（`<pkg>` 可为 `web` / `@nexttimeplayer/api` / `@nexttimeplayer/shared`）。
- 测试中禁止 fake timers；device flow 轮询与 fork 轮询的等待时长必须走注入参数（本计划已全部参数化）。

---

### Task 1: shared 贡献模型（记录构造 / 白名单校验 / 工具函数）

**Files:**
- Create: `packages/shared/src/contribution.ts`
- Modify: `packages/shared/src/index.ts`（追加一行导出）
- Test: `packages/shared/src/__tests__/contribution.test.ts`

**Interfaces:**
- Consumes: `./record` 的 `eventRecordSchema`/`eventDataSchema`/`recordShellSchema`/`recordLinkSchema`/`sourceRefSchema`/`uuidSchema`；`./bili` 的 `BVID_RE`。
- Produces（后续任务逐字依赖）:
  - 类型 `ContributionSourceRecord`、`ContributionPlan { scenario: "correction" | "video"; eventRecord: EventRecord; sourceRecord: ContributionSourceRecord; changedFields: string[] }`、`BuildContributionInput`、`ValidateContributionResult`。
  - `contributionSourceRecordSchema`、`CORRECTION_PATHS`、`CorrectionChanges`、`classifyVideoUrl`、`isValidContributionDate`、`sameJson`、`prettyRecordJson`、`generateSourceId`、`bytesToBase64`、`base64ToBytes`、`buildContribution`、`validateContributionRecords`、`ContributionBuildError`。

- [ ] **Step 1: 写失败测试**

`packages/shared/src/__tests__/contribution.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import {
  ContributionBuildError,
  buildContribution,
  classifyVideoUrl,
  isValidContributionDate,
  prettyRecordJson,
  validateContributionRecords,
} from "../contribution";
import { eventRecordSchema, type EventRecord } from "../record";

const eventId = "11111111-1111-4111-8111-111111111111";
const sourceIdA = "22222222-2222-4222-8222-222222222222";
const sourceIdB = "33333333-3333-4333-8333-333333333333";
const oldSource = "44444444-4444-4444-8444-444444444444";
const now = "2026-12-11T08:00:00.000Z";

const before: EventRecord = eventRecordSchema.parse({
  schemaVersion: 1,
  id: eventId,
  kind: "event",
  revision: 5,
  updatedAt: "2026-11-30T00:00:00.000Z",
  sources: [
    { sourceId: oldSource, locator: "原记录", fields: ["/data/title"] },
  ],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "EP巡演",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: "长春" },
    setlistStatus: "partial",
    setlist: [
      { id: "49307814-94f9-5696-b157-decd1cfc3a2e", position: 1, section: "main", parts: [{ title: "秋酿" }] },
    ],
    links: [{ label: "长春站全场", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/", kind: "other" }],
  },
});

describe("buildContribution · correction", () => {
  it("bumps revision, appends sourceRef and builds the source record", () => {
    const plan = buildContribution({
      scenario: "correction",
      before,
      changes: { title: "长春站巡演（修正）", venue: "GIGO 演艺广场" },
      statement: "官方海报显示场地名称有空格",
      evidenceUrl: "https://example.com/poster",
      sourceId: sourceIdA,
      now,
    });
    expect(plan.scenario).toBe("correction");
    expect(plan.eventRecord.revision).toBe(6);
    expect(plan.eventRecord.updatedAt).toBe(now);
    expect(plan.eventRecord.data.title).toBe("长春站巡演（修正）");
    expect(plan.eventRecord.data.location.venue).toBe("GIGO 演艺广场");
    expect(plan.eventRecord.sources).toHaveLength(2);
    expect(plan.eventRecord.sources[1]).toEqual({
      sourceId: sourceIdA,
      locator: "官方海报显示场地名称有空格",
      fields: ["/data/title", "/data/location/venue"],
    });
    expect(plan.sourceRecord).toMatchObject({
      id: sourceIdA,
      kind: "source",
      revision: 1,
      updatedAt: now,
      sources: [],
      data: { sourceType: "community", url: "https://example.com/poster", retrievedAt: now },
    });
    expect(plan.changedFields).toEqual(["/data/title", "/data/location/venue"]);
  });

  it("rejects empty statements, short statements and no-op edits", () => {
    expect(() =>
      buildContribution({ scenario: "correction", before, changes: { title: "x" }, statement: "太短", evidenceUrl: null, sourceId: sourceIdA, now }),
    ).toThrow(ContributionBuildError);
    expect(() =>
      buildContribution({ scenario: "correction", before, changes: {}, statement: "确实需要十一个字以上", evidenceUrl: null, sourceId: sourceIdA, now }),
    ).toThrowError(/没有检测到任何修改/);
    expect(() =>
      buildContribution({ scenario: "correction", before, changes: { date: "2022-02-30" }, statement: "确实需要十一个字以上", evidenceUrl: null, sourceId: sourceIdA, now }),
    ).toThrowError(/日期格式/);
  });
});

describe("buildContribution · video", () => {
  it("normalizes a bilibili url with query into canonical form", () => {
    const plan = buildContribution({
      scenario: "video",
      before,
      link: { url: "https://www.bilibili.com/video/BV1Md4y1T7VW/?p=2&share_source=copy", label: "饭拍全场" },
      statement: "",
      sourceId: sourceIdB,
      now,
    });
    expect(plan.changedFields).toEqual(["/data/links"]);
    expect(plan.eventRecord.data.links).toHaveLength(2);
    expect(plan.eventRecord.data.links[1]).toEqual({
      label: "饭拍全场",
      url: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
      kind: "video",
    });
    expect(plan.sourceRecord.data).toMatchObject({ title: "饭拍全场", sourceType: "platform", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/" });
    expect(plan.eventRecord.sources[1]).toMatchObject({ sourceId: sourceIdB, fields: ["/data/links"] });
  });

  it("accepts other https platforms as kind=other and rejects b23/http", () => {
    const plan = buildContribution({
      scenario: "video",
      before,
      link: { url: "https://youtu.be/abc123", label: "搬运" },
      statement: "",
      sourceId: sourceIdB,
      now,
    });
    expect(plan.eventRecord.data.links[1]?.kind).toBe("other");
    expect(() =>
      buildContribution({ scenario: "video", before, link: { url: "https://b23.tv/abcdefg", label: "x" }, statement: "", sourceId: sourceIdB, now }),
    ).toThrowError(/B站短链/);
    expect(() =>
      buildContribution({ scenario: "video", before, link: { url: "http://example.com/v", label: "x" }, statement: "", sourceId: sourceIdB, now }),
    ).toThrowError(/https/);
    expect(() =>
      buildContribution({ scenario: "video", before, link: { url: "https://example.com/v", label: " " }, statement: "", sourceId: sourceIdB, now }),
    ).toThrowError(/标题/);
  });
});

describe("validateContributionRecords", () => {
  function correctionPlan() {
    return buildContribution({
      scenario: "correction",
      before,
      changes: { venue: "GIGO 演艺广场" },
      statement: "官方海报显示场地名称有空格",
      evidenceUrl: null,
      sourceId: sourceIdA,
      now,
    });
  }

  it("accepts plans produced by buildContribution", () => {
    const plan = correctionPlan();
    expect(
      validateContributionRecords({ before, after: plan.eventRecord, sourceRecord: plan.sourceRecord }),
    ).toEqual({ ok: true, scenario: "correction", changedFields: ["/data/location/venue"] });
  });

  it("rejects illegal field changes (whitelist only)", () => {
    const plan = correctionPlan();
    const tampered = structuredClone(plan.eventRecord);
    tampered.data.performanceType = "festival";
    expect(validateContributionRecords({ before, after: tampered, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "field_not_allowed",
    });
  });

  it("rejects revision not bumped and missing sources", () => {
    const plan = correctionPlan();
    const noBump = { ...plan.eventRecord, revision: 5 };
    expect(validateContributionRecords({ before, after: noBump, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "revision_not_bumped",
    });
    const droppedSources = { ...plan.eventRecord, sources: [plan.eventRecord.sources[1]!] };
    expect(validateContributionRecords({ before, after: droppedSources, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "sources_not_preserved",
    });
  });

  it("rejects wrong sourceRef fields, updatedAt mismatch and mixed scenarios", () => {
    const plan = correctionPlan();
    const wrongFields = structuredClone(plan.eventRecord);
    wrongFields.sources[1]!.fields = ["/data/title"];
    expect(validateContributionRecords({ before, after: wrongFields, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "source_fields_mismatch",
    });

    const mismatchSource = { ...structuredClone(plan.sourceRecord), updatedAt: "2026-12-11T09:00:00.000Z" };
    expect(validateContributionRecords({ before, after: plan.eventRecord, sourceRecord: mismatchSource })).toEqual({
      ok: false,
      code: "updated_at_mismatch",
    });

    const mixed = structuredClone(plan.eventRecord);
    mixed.data.links = [...before.data.links, { label: "新增", url: "https://example.com/v", kind: "other" }];
    expect(validateContributionRecords({ before, after: mixed, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "mixed_scenarios",
    });
  });

  it("rejects prepended links and kind/url mismatches", () => {
    const plan = buildContribution({
      scenario: "video",
      before,
      link: { url: "https://example.com/v", label: "补充" },
      statement: "",
      sourceId: sourceIdB,
      now,
    });
    const prepended = structuredClone(plan.eventRecord);
    prepended.data.links = [prepended.data.links[1]!, ...before.data.links];
    expect(validateContributionRecords({ before, after: prepended, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "links_invalid",
    });
    const wrongKind = structuredClone(plan.eventRecord);
    wrongKind.data.links[1]!.kind = "video";
    expect(validateContributionRecords({ before, after: wrongKind, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "link_not_allowed",
    });
  });
});

describe("small helpers", () => {
  it("classifyVideoUrl normalizes bilibili and rejects b23", () => {
    expect(classifyVideoUrl("https://www.bilibili.com/video/BV1Md4y1T7VW/?p=2")).toEqual({
      kind: "video",
      url: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
    });
    expect(classifyVideoUrl("https://b23.tv/x")).toBeNull();
    expect(classifyVideoUrl("http://example.com")).toBeNull();
    expect(classifyVideoUrl("not a url")).toBeNull();
  });

  it("isValidContributionDate checks calendar dates", () => {
    expect(isValidContributionDate("2022-07-29")).toBe(true);
    expect(isValidContributionDate("2022-02-30")).toBe(false);
    expect(isValidContributionDate("2022-7-29")).toBe(false);
  });

  it("prettyRecordJson ends with newline", () => {
    expect(prettyRecordJson({ a: 1 }).endsWith("\n")).toBe(true);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @nexttimeplayer/shared exec vitest run src/__tests__/contribution.test.ts`
Expected: FAIL（模块不存在 / 导出未定义）。

- [ ] **Step 3: 实现 contribution.ts**

`packages/shared/src/contribution.ts`：

```ts
import { z } from "zod";
import { BVID_RE } from "./bili";
import {
  eventRecordSchema,
  recordLinkSchema,
  recordShellSchema,
  sourceRefSchema,
  type EventData,
  type EventRecord,
  type RecordLink,
  type SourceRef,
} from "./record";

export const sourceTypeSchema = z.enum(["official", "platform", "community", "spreadsheet", "on_site", "web"]);

export const contributionSourceDataSchema = z.object({
  title: z.string().min(1),
  sourceType: sourceTypeSchema,
  url: z.string().nullable(),
  retrievedAt: z.string().min(1),
  contentAsOf: z.string().nullable(),
  licenseNotice: z.string().nullable(),
  artifactSha256: z.string().nullable(),
});

export const contributionSourceRecordSchema = recordShellSchema.extend({
  kind: z.literal("source"),
  revision: z.literal(1),
  sources: z.array(sourceRefSchema).max(0),
  data: contributionSourceDataSchema,
});
export type ContributionSourceRecord = z.infer<typeof contributionSourceRecordSchema>;

export const CORRECTION_PATHS = {
  title: "/data/title",
  date: "/data/time/date",
  city: "/data/location/city",
  region: "/data/location/region",
  venue: "/data/location/venue",
  address: "/data/location/address",
} as const;
export type CorrectionKey = keyof typeof CORRECTION_PATHS;
export type CorrectionChanges = Partial<Record<CorrectionKey, string | null>>;

const LINKS_PATH = "/data/links";
const LOCATION_WHITELIST = ["city", "region", "venue", "address"] as const;

export class ContributionBuildError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ContributionBuildError";
  }
}

export function normalizeObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeObject);
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]) => [key, normalizeObject(entry)] as const);
    return Object.fromEntries(entries);
  }
  return value;
}

export function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(normalizeObject(left)) === JSON.stringify(normalizeObject(right));
}

export function prettyRecordJson(record: unknown): string {
  return `${JSON.stringify(record, null, 2)}\n`;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function generateSourceId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoApi && typeof cryptoApi.getRandomValues === "function") cryptoApi.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidContributionDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export interface ClassifiedLink {
  kind: "video" | "other";
  url: string;
}

export function classifyVideoUrl(raw: string): ClassifiedLink | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname;
  if (host === "b23.tv" || host.endsWith(".b23.tv")) return null;
  if (host === "bilibili.com" || host.endsWith(".bilibili.com")) {
    const match = url.pathname.match(new RegExp(`/video/(${BVID_RE.source})`));
    if (match?.[1] !== undefined) return { kind: "video", url: `https://www.bilibili.com/video/${match[1]}/` };
    return { kind: "video", url: url.toString() };
  }
  return { kind: "other", url: url.toString() };
}

export interface ContributionPlan {
  scenario: "correction" | "video";
  eventRecord: EventRecord;
  sourceRecord: ContributionSourceRecord;
  changedFields: string[];
}

export interface BuildCorrectionInput {
  scenario: "correction";
  before: EventRecord;
  changes: CorrectionChanges;
  statement: string;
  evidenceUrl: string | null;
  sourceId: string;
  now: string;
}

export interface BuildVideoInput {
  scenario: "video";
  before: EventRecord;
  link: { url: string; label: string };
  statement: string;
  sourceId: string;
  now: string;
}

export type BuildContributionInput = BuildCorrectionInput | BuildVideoInput;

function nullableTrimmed(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function assertCommon(sourceId: string, now: string): void {
  if (!now.endsWith("Z") || !Number.isFinite(Date.parse(now))) {
    throw new ContributionBuildError("invalid_now", "提交时间必须是 UTC ISO 字符串");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sourceId)) {
    throw new ContributionBuildError("invalid_source_id", "来源 ID 必须是 uuid");
  }
}

function buildSourceRecord(sourceId: string, now: string, title: string, sourceType: "community" | "platform", url: string | null): ContributionSourceRecord {
  const parsed = contributionSourceRecordSchema.safeParse({
    schemaVersion: 1,
    id: sourceId,
    kind: "source",
    revision: 1,
    updatedAt: now,
    sources: [],
    data: { title, sourceType, url, retrievedAt: now, contentAsOf: null, licenseNotice: null, artifactSha256: null },
  });
  if (!parsed.success) throw new ContributionBuildError("schema_invalid", "来源记录未通过 schema 校验");
  return parsed.data;
}

function buildCorrection(input: BuildCorrectionInput): ContributionPlan {
  assertCommon(input.sourceId, input.now);
  const statement = input.statement.trim();
  if (statement.length < 10) throw new ContributionBuildError("statement_too_short", "修改说明与来源至少需要 10 个字");
  if (input.evidenceUrl !== null && classifyVideoUrl(input.evidenceUrl) === null) {
    throw new ContributionBuildError("invalid_evidence_url", "佐证链接必须是 https 链接");
  }

  const before = input.before;
  const nextTitle = input.changes.title === undefined ? before.data.title : (input.changes.title ?? "").trim();
  if (nextTitle === "") throw new ContributionBuildError("invalid_title", "标题不能为空");
  const nextDate = input.changes.date === undefined ? before.data.time.date : nullableTrimmed(input.changes.date);
  if (nextDate !== null && !isValidContributionDate(nextDate)) {
    throw new ContributionBuildError("invalid_date", "日期格式应为 YYYY-MM-DD");
  }
  const nextLocation = {
    ...before.data.location,
    city: input.changes.city === undefined ? before.data.location.city : nullableTrimmed(input.changes.city),
    region: input.changes.region === undefined ? before.data.location.region : nullableTrimmed(input.changes.region),
    venue: input.changes.venue === undefined ? before.data.location.venue : nullableTrimmed(input.changes.venue),
    address: input.changes.address === undefined ? before.data.location.address : nullableTrimmed(input.changes.address),
  };

  const changedFields: string[] = [];
  if (nextTitle !== before.data.title) changedFields.push(CORRECTION_PATHS.title);
  if (!sameJson(nextDate, before.data.time.date)) changedFields.push(CORRECTION_PATHS.date);
  for (const key of LOCATION_WHITELIST) {
    if (!sameJson(nextLocation[key], before.data.location[key])) changedFields.push(CORRECTION_PATHS[key]);
  }
  if (changedFields.length === 0) throw new ContributionBuildError("no_changes", "没有检测到任何修改");

  const ref: SourceRef = { sourceId: input.sourceId, locator: statement, fields: changedFields };
  const nextData: EventData = { ...before.data, title: nextTitle, time: { ...before.data.time, date: nextDate }, location: nextLocation };
  const parsed = eventRecordSchema.safeParse({
    ...before,
    revision: before.revision + 1,
    updatedAt: input.now,
    sources: [...before.sources, ref],
    data: nextData,
  });
  if (!parsed.success) throw new ContributionBuildError("schema_invalid", "修改后的记录未通过 schema 校验");
  return {
    scenario: "correction",
    eventRecord: parsed.data,
    sourceRecord: buildSourceRecord(input.sourceId, input.now, "用户提交修正", "community", input.evidenceUrl),
    changedFields,
  };
}

function buildVideo(input: BuildVideoInput): ContributionPlan {
  assertCommon(input.sourceId, input.now);
  const classified = classifyVideoUrl(input.link.url);
  if (classified === null) throw new ContributionBuildError("invalid_link_url", "视频链接必须是 https 链接；B站短链请先解析出 BV 号");
  const label = input.link.label.trim();
  if (label === "") throw new ContributionBuildError("invalid_label", "视频标题不能为空");

  const before = input.before;
  const link: RecordLink = { label, url: classified.url, kind: classified.kind };
  const changedFields = [LINKS_PATH];
  const nextData: EventData = { ...before.data, links: [...before.data.links, link] };
  const ref: SourceRef = { sourceId: input.sourceId, locator: `视频链接补充：${classified.url}`, fields: changedFields };
  const parsed = eventRecordSchema.safeParse({
    ...before,
    revision: before.revision + 1,
    updatedAt: input.now,
    sources: [...before.sources, ref],
    data: nextData,
  });
  if (!parsed.success) throw new ContributionBuildError("schema_invalid", "修改后的记录未通过 schema 校验");
  return {
    scenario: "video",
    eventRecord: parsed.data,
    sourceRecord: buildSourceRecord(input.sourceId, input.now, label, "platform", classified.url),
    changedFields,
  };
}

export function buildContribution(input: BuildContributionInput): ContributionPlan {
  return input.scenario === "correction" ? buildCorrection(input) : buildVideo(input);
}

export type ValidateContributionResult =
  | { ok: true; scenario: "correction" | "video"; changedFields: string[] }
  | { ok: false; code: string };

function withoutKeys(value: object, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!keys.includes(key)) out[key] = entry;
  }
  return out;
}

export function validateContributionRecords(input: {
  before: EventRecord;
  after: EventRecord;
  sourceRecord: ContributionSourceRecord;
}): ValidateContributionResult {
  const { before, after, sourceRecord } = input;
  if (after.id !== before.id) return { ok: false, code: "id_mismatch" };
  if (after.schemaVersion !== before.schemaVersion) return { ok: false, code: "schema_version_changed" };
  if (after.revision !== before.revision + 1) return { ok: false, code: "revision_not_bumped" };
  if (!after.updatedAt.endsWith("Z") || !Number.isFinite(Date.parse(after.updatedAt))) {
    return { ok: false, code: "updated_at_invalid" };
  }
  if (Date.parse(after.updatedAt) < Date.parse(before.updatedAt)) return { ok: false, code: "updated_at_backwards" };
  if (sourceRecord.kind !== "source" || sourceRecord.revision !== 1) return { ok: false, code: "source_record_invalid" };
  if (sourceRecord.updatedAt !== after.updatedAt) return { ok: false, code: "updated_at_mismatch" };

  const beforeData = before.data;
  const afterData = after.data;
  const titleChanged = !sameJson(afterData.title, beforeData.title);
  const dateChanged = !sameJson(afterData.time.date, beforeData.time.date);
  const locationChanged = LOCATION_WHITELIST.some((key) => !sameJson(afterData.location[key], beforeData.location[key]));
  const linksChanged = !sameJson(afterData.links, beforeData.links);

  const afterRest = withoutKeys(afterData, ["title", "time", "location", "links"]);
  const beforeRest = withoutKeys(beforeData, ["title", "time", "location", "links"]);
  if (!sameJson(afterRest, beforeRest)) return { ok: false, code: "field_not_allowed" };
  if (!sameJson(withoutKeys(afterData.time, ["date"]), withoutKeys(beforeData.time, ["date"]))) {
    return { ok: false, code: "field_not_allowed" };
  }
  if (!sameJson(withoutKeys(afterData.location, LOCATION_WHITELIST), withoutKeys(beforeData.location, LOCATION_WHITELIST))) {
    return { ok: false, code: "field_not_allowed" };
  }

  if (linksChanged) {
    if (afterData.links.length !== beforeData.links.length + 1) return { ok: false, code: "links_invalid" };
    for (let index = 0; index < beforeData.links.length; index += 1) {
      if (!sameJson(beforeData.links[index], afterData.links[index])) return { ok: false, code: "links_invalid" };
    }
    const appended = afterData.links[afterData.links.length - 1];
    if (appended === undefined) return { ok: false, code: "links_invalid" };
    if (!recordLinkSchema.safeParse(appended).success) return { ok: false, code: "links_invalid" };
    const classified = classifyVideoUrl(appended.url);
    if (classified === null || classified.url !== appended.url || classified.kind !== appended.kind) {
      return { ok: false, code: "link_not_allowed" };
    }
    if (titleChanged || dateChanged || locationChanged) return { ok: false, code: "mixed_scenarios" };
  }

  const changedFields: string[] = [];
  if (titleChanged) {
    if (afterData.title.trim() === "") return { ok: false, code: "invalid_title" };
    changedFields.push(CORRECTION_PATHS.title);
  }
  if (dateChanged) {
    if (afterData.time.date !== null && !isValidContributionDate(afterData.time.date)) {
      return { ok: false, code: "invalid_date" };
    }
    changedFields.push(CORRECTION_PATHS.date);
  }
  if (locationChanged) {
    for (const key of LOCATION_WHITELIST) {
      if (!sameJson(afterData.location[key], beforeData.location[key])) changedFields.push(CORRECTION_PATHS[key]);
    }
  }
  if (linksChanged) changedFields.push(LINKS_PATH);
  if (changedFields.length === 0) return { ok: false, code: "no_changes" };

  if (after.sources.length !== before.sources.length + 1) return { ok: false, code: "sources_not_preserved" };
  for (let index = 0; index < before.sources.length; index += 1) {
    if (!sameJson(before.sources[index], after.sources[index])) return { ok: false, code: "sources_not_preserved" };
  }
  const ref = after.sources[after.sources.length - 1];
  if (ref === undefined || ref.sourceId !== sourceRecord.id) return { ok: false, code: "source_id_mismatch" };
  const expected = [...changedFields].sort();
  const actual = [...ref.fields].sort();
  if (expected.length !== actual.length || expected.some((field, index) => field !== actual[index])) {
    return { ok: false, code: "source_fields_mismatch" };
  }

  return { ok: true, scenario: linksChanged ? "video" : "correction", changedFields };
}
```

- [ ] **Step 4: 追加导出**

`packages/shared/src/index.ts` 末尾追加：

```ts
export * from "./contribution";
```

- [ ] **Step 5: 运行测试与 typecheck**

Run: `pnpm --filter @nexttimeplayer/shared exec vitest run src/__tests__/contribution.test.ts`
Expected: PASS（12 个用例全绿）。

Run: `pnpm --filter @nexttimeplayer/shared typecheck`
Expected: EXIT 0。

- [ ] **Step 6: 提交**

```bash
git add packages/shared/src/contribution.ts packages/shared/src/index.ts packages/shared/src/__tests__/contribution.test.ts
git commit -m "feat: 新增贡献记录构造与白名单校验共享模型"
```

---

### Task 2: Worker `/api/gh/*` 透传端点 + 环境贯通

**Files:**
- Create: `packages/api/src/env.ts`
- Create: `packages/api/src/gh.ts`
- Modify: `packages/api/src/catalog.ts:1-11,73-82,135-136`
- Modify: `packages/api/src/bili.ts:8-10,62`
- Modify: `packages/api/src/index.ts`
- Modify: `packages/api/package.json`（新增 zod 依赖，由 pnpm 写入）
- Modify: `apps/web/functions/api/[[path]].ts`
- Test: `packages/api/src/__tests__/gh.test.ts`

**Interfaces:**
- Consumes: T1 无直接依赖；Hono 4 `Hono<AppBindings>`。
- Produces:
  - `packages/api/src/env.ts`：`RateLimitKV { get(key): Promise<string|null>; put(key, value, options?: { expirationTtl?: number }): Promise<void> }`、`ApiEnv { GITHUB_APP_ID?; GITHUB_APP_PRIVATE_KEY?; TURNSTILE_SECRET?; RATE_LIMIT? }`、`AppBindings = { Bindings: ApiEnv }`。
  - `packages/api/src/gh.ts`：`GhDeps { fetchUpstream?: typeof fetch; now?: () => number }`、`mountGhRoutes(app: Hono<AppBindings>, deps?: GhDeps): void`、`createIpLimiter`、`ipOf`（T3 在 mountGhRoutes 内追加 contribute handler，并复用 `jsonError`/`readJsonBody`/`verifyTurnstile`/`kvUnderLimit` 等内部函数）。
  - `createApiApp` 返回类型改为 `Hono<AppBindings>`；`mountBiliRoutes` 参数类型同步。
  - 端点：`POST /api/gh/device-code`、`POST /api/gh/device-token`、`POST /api/gh/pulls`、`OPTIONS /api/gh/*`。
  - `packages/api/src/index.ts` 导出 `./env`、`./gh`；functions 入口将 `context.env` 传入 `app.fetch`。

- [ ] **Step 1: 安装 zod 依赖**

Run（仓库根）:

```bash
pnpm --filter @nexttimeplayer/api add zod@^4.0.0
```

Expected: `packages/api/package.json` dependencies 出现 `zod`，`pnpm-lock.yaml` 更新。

- [ ] **Step 2: 写失败测试**

`packages/api/src/__tests__/gh.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { createApiApp } from "../catalog";
import type { ApiEnv } from "../env";

type Route = {
  match: (url: string) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((entry) => entry.match(url));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

const JSON_HEADERS = { "Content-Type": "application/json" };

function post(path: string, body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(body),
  };
}

describe("/api/gh/device-code", () => {
  it("forwards the form-encoded request and returns the upstream body verbatim", async () => {
    const upstreamBody = JSON.stringify({ device_code: "dc", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 });
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url === "https://github.com/login/device/code", handle: () => new Response(upstreamBody, { status: 200, headers: JSON_HEADERS }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const res = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid", scope: "public_repo" }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(upstreamBody);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const call = calls[0];
    expect(call?.url).toBe("https://github.com/login/device/code");
    const forwarded = new URLSearchParams(String(call?.init?.body));
    expect(forwarded.get("client_id")).toBe("cid");
    expect(forwarded.get("scope")).toBe("public_repo");
    expect((call?.init?.headers as Record<string, string>).Accept).toBe("application/json");
  });

  it("rejects invalid JSON and invalid bodies with 400", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch });
    const badJson = await app.request("/api/gh/device-code", { method: "POST", headers: JSON_HEADERS, body: "{" });
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: "invalid_json" });
    const badBody = await app.request("/api/gh/device-code", post("/api/gh/device-code", { client_id: "" }));
    expect(badBody.status).toBe(400);
    expect(await badBody.json()).toEqual({ error: "invalid_body" });
  });

  it("maps upstream network failures to 502", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    const app = createApiApp({ fetchUpstream: failing });
    const res = await app.request("/api/gh/device-code", post("/api/gh/device-code", { client_id: "cid" }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_unreachable" });
  });
});

describe("/api/gh/device-token", () => {
  it("forwards grant_type and requires the exact device grant", async () => {
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url === "https://github.com/login/oauth/access_token", handle: () => Response.json({ error: "authorization_pending" }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const ok = await app.request(
      "/api/gh/device-token",
      post("/api/gh/device-token", { client_id: "cid", device_code: "dc", grant_type: "urn:ietf:params:oauth:grant-type:device_code" }),
    );
    expect(ok.status).toBe(200);
    const forwarded = new URLSearchParams(String(calls[0]?.init?.body));
    expect(forwarded.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:device_code");
    expect(forwarded.get("device_code")).toBe("dc");
    const wrong = await app.request(
      "/api/gh/device-token",
      post("/api/gh/device-token", { client_id: "cid", device_code: "dc", grant_type: "password" }),
    );
    expect(wrong.status).toBe(400);
  });
});

describe("/api/gh/pulls", () => {
  it("requires a bearer token and forwards JSON to api.github.com", async () => {
    const created = JSON.stringify({ number: 12, html_url: "https://github.com/solar-42/fddm/pull/12" });
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url === "https://api.github.com/repos/solar-42/fddm/pulls", handle: () => new Response(created, { status: 201, headers: JSON_HEADERS }) },
    ]);
    const app = createApiApp({ fetchUpstream: upstream });
    const noAuth = await app.request(
      "/api/gh/pulls",
      post("/api/gh/pulls", { title: "t", head: "octocat:contribute/evt-x-1", base: "main", body: "b" }),
    );
    expect(noAuth.status).toBe(401);
    expect(await noAuth.json()).toEqual({ error: "missing_token" });

    const res = await app.request(
      "/api/gh/pulls",
      post(
        "/api/gh/pulls",
        { title: "资料修正：长春站巡演", head: "octocat:contribute/evt-11111111-1", base: "main", body: "正文" },
        { Authorization: "Bearer gho_test" },
      ),
    );
    expect(res.status).toBe(201);
    expect(await res.text()).toBe(created);
    const call = calls[0];
    expect((call?.init?.headers as Record<string, string>).Authorization).toBe("Bearer gho_test");
    const sent = JSON.parse(String(call?.init?.body)) as { title: string; head: string; base: string };
    expect(sent.base).toBe("main");
    expect(sent.head).toBe("octocat:contribute/evt-11111111-1");
  });

  it("answers CORS preflight for the gh namespace", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch });
    const res = await app.request("/api/gh/pulls", { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
    expect(res.headers.get("access-control-allow-headers")).toContain("authorization");
  });
});

describe("rate limiting", () => {
  it("allows 20 requests per minute per ip and rejects the 21st with 429", async () => {
    const { fetch: upstream } = routedFetch([
      { match: () => true, handle: () => Response.json({ ok: true }) },
    ]);
    let clock = 1_000_000;
    const app = createApiApp({ fetchUpstream: upstream, now: () => clock });
    const env: ApiEnv = {};
    for (let index = 0; index < 20; index += 1) {
      const res = await app.request(
        "/api/gh/device-code",
        post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.9" }),
        env,
      );
      expect(res.status).toBe(200);
    }
    const limited = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.9" }),
      env,
    );
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "rate_limited" });
    const otherIp = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.10" }),
      env,
    );
    expect(otherIp.status).toBe(200);
    clock += 61_000;
    const afterWindow = await app.request(
      "/api/gh/device-code",
      post("/api/gh/device-code", { client_id: "cid" }, { "CF-Connecting-IP": "203.0.113.9" }),
      env,
    );
    expect(afterWindow.status).toBe(200);
  });
});
```

注意：`createApiApp` 需要接受 `now`（新增 `ApiDeps.now?: () => number` 并传给 `mountGhRoutes`），否则限流测试无法推进时钟；不要用 fake timers。

- [ ] **Step 3: 运行测试确认失败**

Run: `pnpm --filter @nexttimeplayer/api exec vitest run src/__tests__/gh.test.ts`
Expected: FAIL（`../env` 不存在、`createApiApp` 不认 `now`、gh 路由 404）。

- [ ] **Step 4: 实现 env.ts**

`packages/api/src/env.ts`：

```ts
export interface RateLimitKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface ApiEnv {
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  TURNSTILE_SECRET?: string;
  RATE_LIMIT?: RateLimitKV;
}

export type AppBindings = { Bindings: ApiEnv };
```

- [ ] **Step 5: 实现 gh.ts（本任务只含透传端点与基础设施）**

`packages/api/src/gh.ts`：

```ts
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { AppBindings } from "./env";

export interface GhDeps {
  fetchUpstream?: typeof fetch;
  now?: () => number;
}

export const jsonError = (status: number, code: string): Response => Response.json({ error: code }, { status });

function withNoStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}

export function ipOf(request: Request): string {
  const cf = request.headers.get("CF-Connecting-IP");
  if (cf !== null && cf !== "") return cf;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded !== undefined && forwarded !== "" ? forwarded : "unknown";
}

export function createIpLimiter(options: { limit: number; windowMs: number; now: () => number }): (ip: string) => boolean {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (ip) => {
    const now = options.now();
    const bucket = buckets.get(ip);
    if (bucket === undefined || bucket.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + options.windowMs });
      return true;
    }
    if (bucket.count >= options.limit) return false;
    bucket.count += 1;
    return true;
  };
}

async function readJsonBody<T>(c: Context<AppBindings>, schema: z.ZodType<T>): Promise<T | Response> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return jsonError(400, "invalid_json");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return jsonError(400, "invalid_body");
  return parsed.data;
}

const deviceCodeSchema = z.object({
  client_id: z.string().min(1).max(200),
  scope: z.string().min(1).max(200).default("public_repo"),
});

const deviceTokenSchema = z.object({
  client_id: z.string().min(1).max(200),
  device_code: z.string().min(1).max(500),
  grant_type: z.literal("urn:ietf:params:oauth:grant-type:device_code"),
});

const pullCreateSchema = z.object({
  title: z.string().min(1).max(256),
  head: z.string().min(1).max(256),
  base: z.string().min(1).max(100),
  body: z.string().max(60_000),
});

async function forwardForm(
  fetchUpstream: typeof fetch,
  url: string,
  form: URLSearchParams,
): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await fetchUpstream(url, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
  } catch {
    return jsonError(502, "upstream_unreachable");
  }
  return withNoStore(
    new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    }),
  );
}

function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type",
      "Access-Control-Max-Age": "86400",
    },
  });
}

export function mountGhRoutes(app: Hono<AppBindings>, deps: GhDeps = {}): void {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const now = deps.now ?? Date.now;
  const limiter = createIpLimiter({ limit: 20, windowMs: 60_000, now });

  app.use("/api/gh/*", async (c, next) => {
    if (c.req.method === "OPTIONS") return preflight();
    if (!limiter(ipOf(c.req.raw))) return withNoStore(jsonError(429, "rate_limited"));
    await next();
    c.res.headers.set("Cache-Control", "no-store");
  });

  app.post("/api/gh/device-code", async (c) => {
    const body = await readJsonBody(c, deviceCodeSchema);
    if (body instanceof Response) return body;
    const form = new URLSearchParams({ client_id: body.client_id, scope: body.scope });
    return forwardForm(fetchUpstream, "https://github.com/login/device/code", form);
  });

  app.post("/api/gh/device-token", async (c) => {
    const body = await readJsonBody(c, deviceTokenSchema);
    if (body instanceof Response) return body;
    const form = new URLSearchParams({
      client_id: body.client_id,
      device_code: body.device_code,
      grant_type: body.grant_type,
    });
    return forwardForm(fetchUpstream, "https://github.com/login/oauth/access_token", form);
  });

  app.post("/api/gh/pulls", async (c) => {
    const authorization = c.req.header("authorization") ?? "";
    if (!/^Bearer\s+\S+$/.test(authorization)) return jsonError(401, "missing_token");
    const body = await readJsonBody(c, pullCreateSchema);
    if (body instanceof Response) return body;
    let upstream: Response;
    try {
      upstream = await fetchUpstream("https://api.github.com/repos/solar-42/fddm/pulls", {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: authorization,
          "Content-Type": "application/json",
          "User-Agent": "NextTimePlayer",
        },
        body: JSON.stringify(body),
      });
    } catch {
      return jsonError(502, "upstream_unreachable");
    }
    return withNoStore(
      new Response(await upstream.text(), {
        status: upstream.status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      }),
    );
  });
}
```

- [ ] **Step 6: 接线 catalog.ts / bili.ts / index.ts / functions 入口**

`packages/api/src/catalog.ts` 修改：

1. import 区追加：

```ts
import type { AppBindings } from "./env";
import { mountGhRoutes } from "./gh";
```

2. `ApiDeps` 增加 `now`：

```ts
export interface ApiDeps {
  fetchUpstream?: typeof fetch;
  now?: () => number;
}
```

3. `createApiApp` 签名与 Hono 构造改为 typed，并在 `mountBiliRoutes` 后挂载 gh：

```ts
export function createApiApp(deps: ApiDeps = {}): Hono<AppBindings> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const app = new Hono<AppBindings>();
```

```ts
  mountBiliRoutes(app, { fetchUpstream });
  mountGhRoutes(app, { fetchUpstream, now: deps.now });
```

（`app.notFound`/`app.onError` 不动。）

`packages/api/src/bili.ts` 修改：

1. import 区追加：

```ts
import type { AppBindings } from "./env";
```

2. `mountBiliRoutes` 签名改为：

```ts
export function mountBiliRoutes(app: Hono<AppBindings>, deps: BiliDeps = {}): void {
```

`packages/api/src/index.ts` 改为：

```ts
export * from "./bili";
export * from "./catalog";
export * from "./env";
export * from "./gh";
```

`apps/web/functions/api/[[path]].ts` 改为（唯一的 `as` 断言，台账记录理由：PagesFunction 的 env 是 unknown，绑定类型在 packages/api 定义）：

```ts
import { createApiApp, type ApiEnv } from "@nexttimeplayer/api";

const app = createApiApp();

// 必须显式传入 executionCtx：Hono 的 c.executionCtx 在缺失时会抛错，
// 导致边缘缓存回填的 waitUntil 静默丢失（响应返回后写入被运行时取消）。
// env 透传 gh 代提交所需的 secrets/KV（§8.8）；PagesFunction 的 env 为 unknown，此处断言为 ApiEnv。
export const onRequest: PagesFunction = (context) =>
  app.fetch(context.request, context.env as ApiEnv, {
    waitUntil: (promise) => context.waitUntil(promise),
    passThroughOnException: () => {},
    props: {},
  });
```

- [ ] **Step 7: 运行测试与 typecheck**

Run: `pnpm --filter @nexttimeplayer/api exec vitest run src/__tests__/gh.test.ts`
Expected: PASS（7 个用例全绿）。

Run: `pnpm --filter @nexttimeplayer/api test`
Expected: 既有 bili/catalog 用例不回归。

Run: `pnpm --filter @nexttimeplayer/api typecheck && pnpm --filter web typecheck`
Expected: EXIT 0（Hono 泛型贯通、functions 入口类型正确）。

- [ ] **Step 8: 提交**

```bash
git add packages/api/src/env.ts packages/api/src/gh.ts packages/api/src/catalog.ts packages/api/src/bili.ts packages/api/src/index.ts packages/api/src/__tests__/gh.test.ts packages/api/package.json pnpm-lock.yaml apps/web/functions/api/\[\[path\]\].ts
git commit -m "feat: 新增 gh 透传端点与 Worker 环境贯通"
```

### Task 3: Worker 无账号代提交（GitHub App JWT + `POST /api/gh/contribute`）

**Files:**
- Create: `packages/api/src/ghApp.ts`
- Modify: `packages/api/src/gh.ts`（在 T2 基础上追加 Turnstile/KV/contribute handler）
- Test: `packages/api/src/__tests__/ghApp.test.ts`
- Test: `packages/api/src/__tests__/ghContribute.test.ts`

**Interfaces:**
- Consumes: T1 `eventRecordSchema` / `contributionSourceRecordSchema` / `validateContributionRecords` / `prettyRecordJson` / `bytesToBase64`（均从 `@nexttimeplayer/shared` 根导出）；T2 `GhDeps` / `jsonError` / `readJsonBody` / `ipOf` / `mountGhRoutes` / `ApiEnv`。
- Produces:
  - `packages/api/src/ghApp.ts`：`createAppJwt(appId, privateKeyPem, nowMs): Promise<string>`、`privateKeyToPkcs8(pem): Uint8Array`、`getInstallationToken(env: ApiEnv, deps?: GhAppDeps): Promise<string>`（模块级缓存，5 分钟余量）、`resetGhAppTokenCache(): void`（测试用）、`getRepoFile(token, path, deps?): Promise<{sha: string; content: string} | null>`、`getMainHeadSha`、`createBranch`、`putRepoFile`、`createPullRequest`、`GhAppError { code: "app_not_configured" | "upstream_unreachable" | "upstream_rejected" }`。全部只操作 `solar-42/fddm`。
  - 端点 `POST /api/gh/contribute`：body `{record, sourceRecord, title, body, turnstileToken, statement}` → `201 {prUrl, prNumber, branch}`。
  - 错误码：`400 invalid_json/invalid_body`、`403 turnstile_failed`、`404 record_not_found`、`409 source_exists`、`422 invalid_title_prefix/title_prefix_mismatch/{error:"invalid_contribution", code}`、`429 rate_limited`、`502 github_unreachable/github_rejected/upstream_invalid_record`、`503 bot_not_configured`。
  - 安全（§8.8 边界）：Worker 不记录、不回显 GitHub App 私钥、JWT、安装令牌与贡献正文；不持久化任何请求数据（KV 只存限流计数）。

- [ ] **Step 1: 写 ghApp 失败测试**

`packages/api/src/__tests__/ghApp.test.ts`：

```ts
import { beforeEach, describe, expect, it } from "vitest";
import type { ApiEnv } from "../env";
import {
  createAppJwt,
  createBranch,
  createPullRequest,
  getInstallationToken,
  getMainHeadSha,
  getRepoFile,
  privateKeyToPkcs8,
  putRepoFile,
  resetGhAppTokenCache,
} from "../ghApp";

// 测试专用 RSA 密钥对（2048 位，openssl 生成，仅用于本仓库测试，禁止在生产使用）
const PKCS1_KEY = `-----BEGIN RSA PRIVATE KEY-----
MIIEogIBAAKCAQEApevjHOhNUwT17wvzpVsmEN5475NQRgnwQfcngqBMpFpFize9
HJc99/IGEyku7xsTB/2tPqmCBdnKWmzgY1bOQfS4gGkxQejbmKaxUwNe2r2U4faB
gbsSVG2sVfnurM1f0Xisip7uAphOdFXJvFbLuY3sqVA5BI2OiiRnyGgSNVZm8BFo
O0YHq+8o7MQF3t4Dx00y579ZtWUVUwoUc7gBiEpSAdjhi2bwFQaX2GvVrn+raPW4
umy37ZBLoVgFKdMLGR/INhM5Sj5vHPUfrjSKQOqbzIH4zLLBEP9qgulsMUO0xN93
V/IkZVjNnqcehlQ1A1nkFHjg+5SEqknSPwy6zwIDAQABAoIBAAIfWpmTXFjrwtqR
ZFYmlf3WbYrKjYQX2SjVdBSkKqmlNYHUDWlfCp/k4WUhlq2F/yPbQ5gUq/e3qb3U
gJpTxfIJG2E4M4Bm7bGe6p66pQPAQvnj1ZtV02hRjPVn5F7ms4tSM2S5JwlYhTHQ
uQHOl5wZOSYI2dtIlTrp+9YfC953BCalB4AjRkV0TJi1wy4Z/kzMYm7+rd/2hR/c
8IAbd9Z/9BQr4+L+Fi9zjpW1jex4J4jw+wJusVUwsLvxA6BMQeB3SWRxVsXYKhW6
2Qampw/paK446qzb/ozIk5yHa3PNwVrZfCT/zINs0HD/MnLzJxenK29fANg4WW8o
VBVqG+ECgYEA1amWapz+DpavlLk4NhYIYAoV1dMmMddYnRNbGFl03v4fabMfQIte
D//eyEA2g85INtYB1Mu90/Bb5SxQY56+skQWqnIEmus1WkmHwmSlZ8f/sm+lJURI
V77KmD6NISJqJJqnB+vhNf5f5iGbhba6w0UlXqnXV/tvLoCucQ1l/pUCgYEAxsyM
8dZ7eNMUj7nUxcRhet3Oe3Jho0nYnxw0zScPorF2EKYaiUWOqKXnPjcrOrJ15C5Z
gCs8SlavrmazaWMqrL9E5wb6Kl413X+Cb96sW3TScg+2HNoVczbiAHzqIUNcxBI3
vIxqbM6a5NoOo93pSs5TxEykxjzs3FAC2/SgztMCgYA/60oafvjqOF4yqe6ND65V
vO6nV1G322qhIyc/c5OpGnEfV/zjfE4ZjzyAv+UPLWkhLojBtmoFu4RiXQ13oAgA
oKn/N7j096SwbAr3NtDc6VIveYL4USMrTOKjBSOHZBpI9RM/JWvskTrzR96U9AOP
Y2I4narUoV2zlb+aBp4auQKBgCzerlFHX8b9nX5zKxsYIAhjV991CaSZXlNLQn+r
eVP3SfaoBwVEtdZK286nFRLChOljrL/JAmqk9jIe7A+1WkRzR1H9uSkm6nF7/izR
zYU28OjdsvUAJCdFE+2YRCAN3DpFAl+EMeEtILjWnsdNpwJDX5TG18oGpk9zn7GV
nVYRAoGActBnCvDiSeAzR9W6tVoi3iAyYAkHePqAadlpAGDexkR8dl5XaQP8J413
5aNpPwHrC+bfMOkA5VZs1PDg35hPqb74/sekpU+Iub6itYops3a7ry1WV2vp1OYH
ejQK4jRJ6sImFUukurdiTgLzw8PHfj1QudueY4rmjnBzbMEYjNA=
-----END RSA PRIVATE KEY-----`;

const PKCS8_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQCl6+Mc6E1TBPXv
C/OlWyYQ3njvk1BGCfBB9yeCoEykWkWLN70clz338gYTKS7vGxMH/a0+qYIF2cpa
bOBjVs5B9LiAaTFB6NuYprFTA17avZTh9oGBuxJUbaxV+e6szV/ReKyKnu4CmE50
Vcm8Vsu5jeypUDkEjY6KJGfIaBI1VmbwEWg7Rger7yjsxAXe3gPHTTLnv1m1ZRVT
ChRzuAGISlIB2OGLZvAVBpfYa9Wuf6to9bi6bLftkEuhWAUp0wsZH8g2EzlKPm8c
9R+uNIpA6pvMgfjMssEQ/2qC6WwxQ7TE33dX8iRlWM2epx6GVDUDWeQUeOD7lISq
SdI/DLrPAgMBAAECggEAAh9amZNcWOvC2pFkViaV/dZtisqNhBfZKNV0FKQqqaU1
gdQNaV8Kn+ThZSGWrYX/I9tDmBSr97epvdSAmlPF8gkbYTgzgGbtsZ7qnrqlA8BC
+ePVm1XTaFGM9WfkXuazi1IzZLknCViFMdC5Ac6XnBk5JgjZ20iVOun71h8L3ncE
JqUHgCNGRXRMmLXDLhn+TMxibv6t3/aFH9zwgBt31n/0FCvj4v4WL3OOlbWN7Hgn
iPD7Am6xVTCwu/EDoExB4HdJZHFWxdgqFbrZBqanD+lorjjqrNv+jMiTnIdrc83B
Wtl8JP/Mg2zQcP8ycvMnF6crb18A2DhZbyhUFWob4QKBgQDVqZZqnP4Olq+UuTg2
FghgChXV0yYx11idE1sYWXTe/h9psx9Ai14P/97IQDaDzkg21gHUy73T8FvlLFBj
nr6yRBaqcgSa6zVaSYfCZKVnx/+yb6UlREhXvsqYPo0hImokmqcH6+E1/l/mIZuF
trrDRSVeqddX+28ugK5xDWX+lQKBgQDGzIzx1nt40xSPudTFxGF63c57cmGjSdif
HDTNJw+isXYQphqJRY6opec+Nys6snXkLlmAKzxKVq+uZrNpYyqsv0TnBvoqXjXd
f4Jv3qxbdNJyD7Yc2hVzNuIAfOohQ1zEEje8jGpszprk2g6j3elKzlPETKTGPOzc
UALb9KDO0wKBgD/rShp++Oo4XjKp7o0PrlW87qdXUbfbaqEjJz9zk6kacR9X/ON8
ThmPPIC/5Q8taSEuiMG2agW7hGJdDXegCACgqf83uPT3pLBsCvc20NzpUi95gvhR
IytM4qMFI4dkGkj1Ez8la+yROvNH3pT0A49jYjidqtShXbOVv5oGnhq5AoGALN6u
UUdfxv2dfnMrGxggCGNX33UJpJleU0tCf6t5U/dJ9qgHBUS11krbzqcVEsKE6WOs
v8kCaqT2Mh7sD7VaRHNHUf25KSbqcXv+LNHNhTbw6N2y9QAkJ0UT7ZhEIA3cOkUC
X4Qx4S0guNaex02nAkNflMbXygamT3OfsZWdVhECgYBy0GcK8OJJ4DNH1bq1WiLe
IDJgCQd4+oBp2WkAYN7GRHx2XldpA/wnjXflo2k/AesL5t8w6QDlVmzU8ODfmE+p
vvj+x6SlT4i5vqK1iimzdruvLVZXa+nU5gd6NAriNEnqwiYVS6S6t2JOAvPDw8d+
PVC5255jiuaOcHNswRiM0A==
-----END PRIVATE KEY-----`;

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApevjHOhNUwT17wvzpVsm
EN5475NQRgnwQfcngqBMpFpFize9HJc99/IGEyku7xsTB/2tPqmCBdnKWmzgY1bO
QfS4gGkxQejbmKaxUwNe2r2U4faBgbsSVG2sVfnurM1f0Xisip7uAphOdFXJvFbL
uY3sqVA5BI2OiiRnyGgSNVZm8BFoO0YHq+8o7MQF3t4Dx00y579ZtWUVUwoUc7gB
iEpSAdjhi2bwFQaX2GvVrn+raPW4umy37ZBLoVgFKdMLGR/INhM5Sj5vHPUfrjSK
QOqbzIH4zLLBEP9qgulsMUO0xN93V/IkZVjNnqcehlQ1A1nkFHjg+5SEqknSPwy6
zwIDAQAB
-----END PUBLIC KEY-----`;

const APP_ID = "123456";
const NOW = Date.parse("2026-12-11T08:00:00.000Z");
const appEnv: ApiEnv = { GITHUB_APP_ID: APP_ID, GITHUB_APP_PRIVATE_KEY: PKCS1_KEY };

type Route = {
  match: (url: string, init?: RequestInit) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((entry) => entry.match(url, init));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function decodeAndVerifyJwt(jwt: string): Promise<{
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  valid: boolean;
}> {
  const parts = jwt.split(".");
  expect(parts).toHaveLength(3);
  const headerPart = parts[0] ?? "";
  const payloadPart = parts[1] ?? "";
  const signaturePart = parts[2] ?? "";
  const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerPart))) as Record<string, unknown>;
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadPart))) as Record<string, unknown>;
  const key = await crypto.subtle.importKey(
    "spki",
    pemToDer(PUBLIC_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64UrlToBytes(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  return { header, payload, valid };
}

describe("createAppJwt", () => {
  it("signs an RS256 JWT that verifies with the fixture public key", async () => {
    const jwt = await createAppJwt(APP_ID, PKCS1_KEY, NOW);
    const { header, payload, valid } = await decodeAndVerifyJwt(jwt);
    expect(valid).toBe(true);
    expect(header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(payload).toEqual({
      iat: Math.floor(NOW / 1000) - 60,
      exp: Math.floor(NOW / 1000) + 540,
      iss: APP_ID,
    });
  });

  it("wraps PKCS#1 into PKCS#8 and passes PKCS#8 through unchanged", async () => {
    const fromPkcs1 = await createAppJwt(APP_ID, PKCS1_KEY, NOW);
    const fromPkcs8 = await createAppJwt(APP_ID, PKCS8_KEY, NOW);
    expect((await decodeAndVerifyJwt(fromPkcs1)).valid).toBe(true);
    expect((await decodeAndVerifyJwt(fromPkcs8)).valid).toBe(true);
    // RSASSA-PKCS1-v1_5 是确定性签名：同一密钥材料两种编码应产出逐字节相同的 JWT
    expect(fromPkcs1).toBe(fromPkcs8);
    expect(privateKeyToPkcs8(PKCS8_KEY)).toEqual(pemToDer(PKCS8_KEY));
  });
});

describe("getInstallationToken", () => {
  beforeEach(() => {
    resetGhAppTokenCache();
  });

  it("exchanges an app JWT for an installation token and caches it", async () => {
    let installationsCalls = 0;
    let tokenCalls = 0;
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url) => url === "https://api.github.com/app/installations",
        handle: () => {
          installationsCalls += 1;
          return Response.json([{ id: 777 }]);
        },
      },
      {
        match: (url) => url === "https://api.github.com/app/installations/777/access_tokens",
        handle: () => {
          tokenCalls += 1;
          return Response.json({ token: "ghs_bot", expires_at: "2026-12-11T09:00:00Z" }, { status: 201 });
        },
      },
    ]);
    const deps = { fetchUpstream: upstream, now: () => NOW };
    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_bot");
    expect(installationsCalls).toBe(1);
    expect(tokenCalls).toBe(1);
    const auth = (calls[0]?.init?.headers as Record<string, string>).Authorization;
    expect(auth.startsWith("Bearer eyJ")).toBe(true);

    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_bot");
    expect(installationsCalls).toBe(1);
    expect(tokenCalls).toBe(1);
  });

  it("refreshes the token when it enters the 5 minute margin", async () => {
    let clock = NOW;
    let tokenCalls = 0;
    const { fetch: upstream } = routedFetch([
      { match: (url) => url === "https://api.github.com/app/installations", handle: () => Response.json([{ id: 777 }]) },
      {
        match: (url) => url === "https://api.github.com/app/installations/777/access_tokens",
        handle: () => {
          tokenCalls += 1;
          return Response.json({ token: `ghs_${tokenCalls}`, expires_at: "2026-12-11T09:00:00Z" }, { status: 201 });
        },
      },
    ]);
    const deps = { fetchUpstream: upstream, now: () => clock };
    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_1");
    clock = Date.parse("2026-12-11T08:56:00Z");
    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_2");
    expect(tokenCalls).toBe(2);
  });

  it("throws app_not_configured without app credentials", async () => {
    await expect(
      getInstallationToken({}, { fetchUpstream: routedFetch([]).fetch, now: () => NOW }),
    ).rejects.toMatchObject({ code: "app_not_configured" });
  });

  it("maps an unreachable GitHub to upstream_unreachable", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    await expect(getInstallationToken(appEnv, { fetchUpstream: failing, now: () => NOW })).rejects.toMatchObject({
      code: "upstream_unreachable",
    });
  });
});

describe("repo helpers", () => {
  it("getRepoFile decodes base64 containing newlines and maps 404 to null", async () => {
    const content = "{\"title\":\"长春\"}";
    const encoded = Buffer.from(content, "utf8").toString("base64");
    const wrapped = `${encoded.slice(0, 8)}\n${encoded.slice(8)}`;
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.includes("/contents/data/events/abc.json"),
        handle: () => Response.json({ sha: "eventsha", content: wrapped, encoding: "base64" }),
      },
    ]);
    expect(await getRepoFile("ghs_bot", "data/events/abc.json", { fetchUpstream: upstream })).toEqual({
      sha: "eventsha",
      content,
    });
    expect(await getRepoFile("ghs_bot", "data/events/abc.json", { fetchUpstream: routedFetch([]).fetch })).toBeNull();
  });

  it("writes branches, files and pull requests against solar-42/fddm", async () => {
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url.endsWith("/git/ref/heads/main"), handle: () => Response.json({ object: { sha: "headsha" } }) },
      { match: (url) => url.endsWith("/git/refs"), handle: () => Response.json({}, { status: 201 }) },
      {
        match: (url, init) => url.includes("/contents/data/events/abc.json") && init?.method === "PUT",
        handle: () => Response.json({}, { status: 200 }),
      },
      {
        match: (url, init) => url.includes("/contents/data/sources/new.json") && init?.method === "PUT",
        handle: () => Response.json({}, { status: 201 }),
      },
      {
        match: (url) => url.endsWith("/pulls"),
        handle: () => Response.json({ number: 42, html_url: "https://github.com/solar-42/fddm/pull/42" }, { status: 201 }),
      },
    ]);
    expect(await getMainHeadSha("ghs_bot", { fetchUpstream: upstream })).toBe("headsha");
    await createBranch("ghs_bot", "bot/contribute/abc-1", "headsha", { fetchUpstream: upstream });
    await putRepoFile(
      "ghs_bot",
      {
        path: "data/events/abc.json",
        contentBase64: "eyJ9",
        message: "资料修正: t (r1→r2)",
        branch: "bot/contribute/abc-1",
        sha: "eventsha",
      },
      { fetchUpstream: upstream },
    );
    const pr = await createPullRequest(
      "ghs_bot",
      { title: "资料修正：t", body: "正文", head: "bot/contribute/abc-1" },
      { fetchUpstream: upstream },
    );
    expect(pr).toEqual({ number: 42, htmlUrl: "https://github.com/solar-42/fddm/pull/42" });

    const branchCall = calls.find((call) => call.url.endsWith("/git/refs"));
    expect(JSON.parse(String(branchCall?.init?.body))).toEqual({
      ref: "refs/heads/bot/contribute/abc-1",
      sha: "headsha",
    });
    const putCall = calls.find((call) => call.url.includes("/contents/data/events/abc.json"));
    expect(putCall?.url).toBe("https://api.github.com/repos/solar-42/fddm/contents/data/events/abc.json");
    expect(JSON.parse(String(putCall?.init?.body))).toEqual({
      message: "资料修正: t (r1→r2)",
      content: "eyJ9",
      branch: "bot/contribute/abc-1",
      sha: "eventsha",
    });
    const prCall = calls.find((call) => call.url.endsWith("/pulls"));
    expect(JSON.parse(String(prCall?.init?.body))).toEqual({
      title: "资料修正：t",
      body: "正文",
      head: "bot/contribute/abc-1",
      base: "main",
    });
  });

  it("omits sha when creating a brand new file", async () => {
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url, init) => url.includes("/contents/data/sources/new.json") && init?.method === "PUT",
        handle: () => Response.json({}, { status: 201 }),
      },
    ]);
    await putRepoFile(
      "ghs_bot",
      { path: "data/sources/new.json", contentBase64: "eyJ9", message: "feat: new", branch: "bot/contribute/x-1" },
      { fetchUpstream: upstream },
    );
    const sent = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>;
    expect("sha" in sent).toBe(false);
    expect(sent.branch).toBe("bot/contribute/x-1");
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter @nexttimeplayer/api exec vitest run src/__tests__/ghApp.test.ts`
Expected: FAIL（`../ghApp` 模块不存在）。

- [ ] **Step 3: 实现 ghApp.ts**

`packages/api/src/ghApp.ts`：

```ts
import { base64ToBytes } from "@nexttimeplayer/shared";
import type { ApiEnv } from "./env";

export const FDDM_OWNER = "solar-42";
export const FDDM_REPO = "fddm";
export const FDDM_BASE_BRANCH = "main";

const GITHUB_API = "https://api.github.com";

export class GhAppError extends Error {
  constructor(
    public readonly code: "app_not_configured" | "upstream_unreachable" | "upstream_rejected",
    message: string,
  ) {
    super(message);
    this.name = "GhAppError";
  }
}

export interface GhAppDeps {
  fetchUpstream?: typeof fetch;
  now?: () => number;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function utf8ToBase64Url(text: string): string {
  return bytesToBase64Url(new TextEncoder().encode(text));
}

function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  let binary: string;
  try {
    binary = atob(body);
  } catch {
    throw new GhAppError("app_not_configured", "私钥 PEM 无法解码");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function derLength(length: number): Uint8Array {
  if (length < 0x80) return new Uint8Array([length]);
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derWrap(tag: number, content: Uint8Array): Uint8Array {
  const length = derLength(content.length);
  const out = new Uint8Array(1 + length.length + content.length);
  out[0] = tag;
  out.set(length, 1);
  out.set(content, 1 + length.length);
  return out;
}

// AlgorithmIdentifier: rsaEncryption OID + NULL 参数
const RSA_ALGORITHM_IDENTIFIER = new Uint8Array([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
]);

// WebCrypto importKey("pkcs8") 不接受 PKCS#1；按 PEM 标签决定是否包裹
export function privateKeyToPkcs8(pem: string): Uint8Array {
  const der = pemToDer(pem);
  const label = pem.match(/-----BEGIN ([A-Z0-9 ]+)-----/)?.[1];
  if (label !== "RSA PRIVATE KEY") return der;
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const octetString = derWrap(0x04, der);
  return derWrap(0x30, concatBytes(version, RSA_ALGORITHM_IDENTIFIER, octetString));
}

export async function createAppJwt(appId: string, privateKeyPem: string, nowMs: number): Promise<string> {
  const header = utf8ToBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = utf8ToBase64Url(
    JSON.stringify({
      iat: Math.floor(nowMs / 1000) - 60,
      exp: Math.floor(nowMs / 1000) + 540,
      iss: appId,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyToPkcs8(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)),
  );
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

interface InstallationTokenCache {
  appId: string;
  token: string;
  expiresAtMs: number;
}

let tokenCache: InstallationTokenCache | null = null;

export function resetGhAppTokenCache(): void {
  tokenCache = null;
}

function githubHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "NextTimePlayer",
    ...extra,
  };
}

async function fetchGithub(fetchUpstream: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchUpstream(url, init);
  } catch {
    throw new GhAppError("upstream_unreachable", "无法访问 GitHub API");
  }
}

export async function getInstallationToken(env: ApiEnv, deps: GhAppDeps = {}): Promise<string> {
  const appId = env.GITHUB_APP_ID;
  const privateKey = env.GITHUB_APP_PRIVATE_KEY;
  if (appId === undefined || appId === "" || privateKey === undefined || privateKey === "") {
    throw new GhAppError("app_not_configured", "GitHub App 未配置");
  }
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const nowMs = (deps.now ?? Date.now)();
  if (tokenCache !== null && tokenCache.appId === appId && tokenCache.expiresAtMs - nowMs > 5 * 60_000) {
    return tokenCache.token;
  }

  const jwt = await createAppJwt(appId, privateKey, nowMs);
  const installationsRes = await fetchGithub(fetchUpstream, `${GITHUB_API}/app/installations`, {
    headers: githubHeaders(jwt),
  });
  if (installationsRes.status !== 200) {
    throw new GhAppError("upstream_rejected", `安装列表请求失败（HTTP ${installationsRes.status}）`);
  }
  const installations = (await installationsRes.json()) as Array<{ id?: unknown }>;
  const installationId = Array.isArray(installations) ? installations[0]?.id : undefined;
  if (typeof installationId !== "number") {
    throw new GhAppError("upstream_rejected", "未找到 fddm 的 App 安装");
  }

  const tokenRes = await fetchGithub(
    fetchUpstream,
    `${GITHUB_API}/app/installations/${installationId}/access_tokens`,
    { method: "POST", headers: githubHeaders(jwt) },
  );
  if (tokenRes.status !== 201) {
    throw new GhAppError("upstream_rejected", `安装令牌请求失败（HTTP ${tokenRes.status}）`);
  }
  const tokenBody = (await tokenRes.json()) as { token?: unknown; expires_at?: unknown };
  if (typeof tokenBody.token !== "string" || typeof tokenBody.expires_at !== "string") {
    throw new GhAppError("upstream_rejected", "安装令牌响应格式无效");
  }
  const expiresAtMs = Date.parse(tokenBody.expires_at);
  if (!Number.isFinite(expiresAtMs)) {
    throw new GhAppError("upstream_rejected", "安装令牌过期时间无效");
  }
  tokenCache = { appId, token: tokenBody.token, expiresAtMs };
  return tokenBody.token;
}

export interface RepoFile {
  sha: string;
  content: string;
}

export async function getRepoFile(token: string, path: string, deps: GhAppDeps = {}): Promise<RepoFile | null> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(
    fetchUpstream,
    `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/contents/${path}?ref=${FDDM_BASE_BRANCH}`,
    { headers: githubHeaders(token) },
  );
  if (res.status === 404) return null;
  if (res.status !== 200) {
    throw new GhAppError("upstream_rejected", `读取 ${path} 失败（HTTP ${res.status}）`);
  }
  const body = (await res.json()) as { sha?: unknown; content?: unknown };
  if (typeof body.sha !== "string" || typeof body.content !== "string") {
    throw new GhAppError("upstream_rejected", `读取 ${path} 响应格式无效`);
  }
  const content = new TextDecoder().decode(base64ToBytes(body.content.replace(/\s+/g, "")));
  return { sha: body.sha, content };
}

export async function getMainHeadSha(token: string, deps: GhAppDeps = {}): Promise<string> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(
    fetchUpstream,
    `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/git/ref/heads/${FDDM_BASE_BRANCH}`,
    { headers: githubHeaders(token) },
  );
  if (res.status !== 200) {
    throw new GhAppError("upstream_rejected", `读取 ${FDDM_BASE_BRANCH} 失败（HTTP ${res.status}）`);
  }
  const body = (await res.json()) as { object?: { sha?: unknown } };
  const sha = body.object?.sha;
  if (typeof sha !== "string") {
    throw new GhAppError("upstream_rejected", "main ref 响应格式无效");
  }
  return sha;
}

export async function createBranch(
  token: string,
  branch: string,
  fromSha: string,
  deps: GhAppDeps = {},
): Promise<void> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(fetchUpstream, `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/git/refs`, {
    method: "POST",
    headers: githubHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: fromSha }),
  });
  if (res.status !== 201) {
    throw new GhAppError("upstream_rejected", `创建分支失败（HTTP ${res.status}）`);
  }
}

export interface PutRepoFileInput {
  path: string;
  contentBase64: string;
  message: string;
  branch: string;
  sha?: string;
}

export async function putRepoFile(token: string, input: PutRepoFileInput, deps: GhAppDeps = {}): Promise<void> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(fetchUpstream, `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/contents/${input.path}`, {
    method: "PUT",
    headers: githubHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      message: input.message,
      content: input.contentBase64,
      branch: input.branch,
      ...(input.sha === undefined ? {} : { sha: input.sha }),
    }),
  });
  if (res.status !== 200 && res.status !== 201) {
    throw new GhAppError("upstream_rejected", `写入 ${input.path} 失败（HTTP ${res.status}）`);
  }
}

export async function createPullRequest(
  token: string,
  input: { title: string; body: string; head: string },
  deps: GhAppDeps = {},
): Promise<{ number: number; htmlUrl: string }> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(fetchUpstream, `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/pulls`, {
    method: "POST",
    headers: githubHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ title: input.title, body: input.body, head: input.head, base: FDDM_BASE_BRANCH }),
  });
  if (res.status !== 201) {
    throw new GhAppError("upstream_rejected", `创建 PR 失败（HTTP ${res.status}）`);
  }
  const body = (await res.json()) as { number?: unknown; html_url?: unknown };
  if (typeof body.number !== "number" || typeof body.html_url !== "string") {
    throw new GhAppError("upstream_rejected", "创建 PR 响应格式无效");
  }
  return { number: body.number, htmlUrl: body.html_url };
}
```

- [ ] **Step 4: 写 contribute 端点失败测试**

`packages/api/src/__tests__/ghContribute.test.ts`：

```ts
import { beforeEach, describe, expect, it } from "vitest";
import { createApiApp } from "../catalog";
import type { ApiEnv, RateLimitKV } from "../env";
import { resetGhAppTokenCache } from "../ghApp";

// 测试专用 RSA 私钥（与 ghApp.test.ts 同一把，2048 位，仅测试用）
const PKCS1_KEY = `-----BEGIN RSA PRIVATE KEY-----
MIIEogIBAAKCAQEApevjHOhNUwT17wvzpVsmEN5475NQRgnwQfcngqBMpFpFize9
HJc99/IGEyku7xsTB/2tPqmCBdnKWmzgY1bOQfS4gGkxQejbmKaxUwNe2r2U4faB
gbsSVG2sVfnurM1f0Xisip7uAphOdFXJvFbLuY3sqVA5BI2OiiRnyGgSNVZm8BFo
O0YHq+8o7MQF3t4Dx00y579ZtWUVUwoUc7gBiEpSAdjhi2bwFQaX2GvVrn+raPW4
umy37ZBLoVgFKdMLGR/INhM5Sj5vHPUfrjSKQOqbzIH4zLLBEP9qgulsMUO0xN93
V/IkZVjNnqcehlQ1A1nkFHjg+5SEqknSPwy6zwIDAQABAoIBAAIfWpmTXFjrwtqR
ZFYmlf3WbYrKjYQX2SjVdBSkKqmlNYHUDWlfCp/k4WUhlq2F/yPbQ5gUq/e3qb3U
gJpTxfIJG2E4M4Bm7bGe6p66pQPAQvnj1ZtV02hRjPVn5F7ms4tSM2S5JwlYhTHQ
uQHOl5wZOSYI2dtIlTrp+9YfC953BCalB4AjRkV0TJi1wy4Z/kzMYm7+rd/2hR/c
8IAbd9Z/9BQr4+L+Fi9zjpW1jex4J4jw+wJusVUwsLvxA6BMQeB3SWRxVsXYKhW6
2Qampw/paK446qzb/ozIk5yHa3PNwVrZfCT/zINs0HD/MnLzJxenK29fANg4WW8o
VBVqG+ECgYEA1amWapz+DpavlLk4NhYIYAoV1dMmMddYnRNbGFl03v4fabMfQIte
D//eyEA2g85INtYB1Mu90/Bb5SxQY56+skQWqnIEmus1WkmHwmSlZ8f/sm+lJURI
V77KmD6NISJqJJqnB+vhNf5f5iGbhba6w0UlXqnXV/tvLoCucQ1l/pUCgYEAxsyM
8dZ7eNMUj7nUxcRhet3Oe3Jho0nYnxw0zScPorF2EKYaiUWOqKXnPjcrOrJ15C5Z
gCs8SlavrmazaWMqrL9E5wb6Kl413X+Cb96sW3TScg+2HNoVczbiAHzqIUNcxBI3
vIxqbM6a5NoOo93pSs5TxEykxjzs3FAC2/SgztMCgYA/60oafvjqOF4yqe6ND65V
vO6nV1G322qhIyc/c5OpGnEfV/zjfE4ZjzyAv+UPLWkhLojBtmoFu4RiXQ13oAgA
oKn/N7j096SwbAr3NtDc6VIveYL4USMrTOKjBSOHZBpI9RM/JWvskTrzR96U9AOP
Y2I4narUoV2zlb+aBp4auQKBgCzerlFHX8b9nX5zKxsYIAhjV991CaSZXlNLQn+r
eVP3SfaoBwVEtdZK286nFRLChOljrL/JAmqk9jIe7A+1WkRzR1H9uSkm6nF7/izR
zYU28OjdsvUAJCdFE+2YRCAN3DpFAl+EMeEtILjWnsdNpwJDX5TG18oGpk9zn7GV
nVYRAoGActBnCvDiSeAzR9W6tVoi3iAyYAkHePqAadlpAGDexkR8dl5XaQP8J413
5aNpPwHrC+bfMOkA5VZs1PDg35hPqb74/sekpU+Iub6itYops3a7ry1WV2vp1OYH
ejQK4jRJ6sImFUukurdiTgLzw8PHfj1QudueY4rmjnBzbMEYjNA=
-----END RSA PRIVATE KEY-----`;

const APP_ENV: ApiEnv = { GITHUB_APP_ID: "123456", GITHUB_APP_PRIVATE_KEY: PKCS1_KEY };

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE_ID = "22222222-2222-4222-8222-222222222222";
const NOW = "2026-12-11T00:00:00Z";
const CLOCK = Date.parse(NOW);

const CURRENT_RECORD = {
  schemaVersion: 2,
  id: EVENT_ID,
  kind: "event",
  revision: 5,
  updatedAt: "2026-01-01T00:00:00.000Z",
  sources: [{ sourceId: "33333333-3333-4333-8333-333333333333", locator: "sheet=123", fields: ["/data"] }],
  data: {
    title: "长春站巡演",
    artistIds: ["44444444-4444-4444-8444-444444444444"],
    performanceType: "livehouse",
    originalType: "original",
    status: "confirmed",
    time: { date: "2026-03-01", startsAt: "19:30", timeZone: "Asia/Shanghai" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "示例场馆", address: null },
    setlistStatus: "draft",
    setlist: [],
    links: [],
  },
};

const AFTER_RECORD = {
  ...CURRENT_RECORD,
  revision: 6,
  updatedAt: NOW,
  sources: [
    ...CURRENT_RECORD.sources,
    { sourceId: SOURCE_ID, locator: "来源：巡演群公告截图", fields: ["/data/location/city"] },
  ],
  data: { ...CURRENT_RECORD.data, location: { ...CURRENT_RECORD.data.location, city: "上海" } },
};

const SOURCE_RECORD = {
  schemaVersion: 1,
  id: SOURCE_ID,
  kind: "source",
  revision: 1,
  updatedAt: NOW,
  sources: [],
  data: {
    title: "用户提交修正",
    sourceType: "community",
    url: null,
    retrievedAt: NOW,
    contentAsOf: null,
    licenseNotice: null,
    artifactSha256: null,
  },
};

const PR_BODY = [
  "## 修改内容",
  "- /data/location/city: 长春 → 上海",
  "",
  "## 来源与权利依据",
  "巡演群公告截图",
  "",
  "## 验证方式",
  "按公告核对",
  "",
  "## 贡献者声明",
  "贡献者：匿名（未验证）",
].join("\n");

const CURRENT_B64 = Buffer.from(`${JSON.stringify(CURRENT_RECORD, null, 2)}\n`, "utf8").toString("base64");

type Route = {
  match: (url: string, init?: RequestInit) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((entry) => entry.match(url, init));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

function post(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

function githubRoutes(options: { eventFileMissing?: boolean; siteverify?: "ok" | "fail" } = {}) {
  const routes: Route[] = [
    {
      match: (url) => url === "https://api.github.com/app/installations",
      handle: () => Response.json([{ id: 777 }]),
    },
    {
      match: (url) => url === "https://api.github.com/app/installations/777/access_tokens",
      handle: () => Response.json({ token: "ghs_bot", expires_at: "2026-12-11T01:00:00Z" }, { status: 201 }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/events/${EVENT_ID}.json`) && init?.method !== "PUT",
      handle: () =>
        options.eventFileMissing === true
          ? new Response("not found", { status: 404 })
          : Response.json({ sha: "eventsha", content: CURRENT_B64, encoding: "base64" }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/events/${EVENT_ID}.json`) && init?.method === "PUT",
      handle: () => Response.json({}, { status: 200 }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/sources/${SOURCE_ID}.json`) && init?.method !== "PUT",
      handle: () => new Response("not found", { status: 404 }),
    },
    {
      match: (url, init) => url.includes(`/contents/data/sources/${SOURCE_ID}.json`) && init?.method === "PUT",
      handle: () => Response.json({}, { status: 201 }),
    },
    { match: (url) => url.endsWith("/git/ref/heads/main"), handle: () => Response.json({ object: { sha: "headsha" } }) },
    { match: (url) => url.endsWith("/git/refs"), handle: () => Response.json({}, { status: 201 }) },
    {
      match: (url) => url.endsWith("/pulls"),
      handle: () => Response.json({ number: 42, html_url: "https://github.com/solar-42/fddm/pull/42" }, { status: 201 }),
    },
  ];
  if (options.siteverify !== undefined) {
    routes.unshift({
      match: (url) => url === "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      handle: () => Response.json({ success: options.siteverify === "ok" }),
    });
  }
  return routedFetch(routes);
}

function contributeBody(): Record<string, unknown> {
  return {
    record: AFTER_RECORD,
    sourceRecord: SOURCE_RECORD,
    title: "资料修正：长春站巡演",
    body: PR_BODY,
    turnstileToken: "",
    statement: "巡演群公告截图，场地城市应为上海",
  };
}

describe("POST /api/gh/contribute", () => {
  beforeEach(() => {
    resetGhAppTokenCache();
  });

  it("creates the branch, writes both records and opens a PR", async () => {
    const { fetch: upstream, calls } = githubRoutes();
    const app = createApiApp({ fetchUpstream: upstream, now: () => CLOCK });
    const res = await app.request(
      "/api/gh/contribute",
      post(contributeBody(), { "CF-Connecting-IP": "203.0.113.5" }),
      APP_ENV,
    );
    expect(res.status).toBe(201);
    const payload = (await res.json()) as { prUrl: string; prNumber: number; branch: string };
    expect(payload).toEqual({
      prUrl: "https://github.com/solar-42/fddm/pull/42",
      prNumber: 42,
      branch: `bot/contribute/${EVENT_ID.slice(0, 8)}-${CLOCK}`,
    });

    const branchCall = calls.find((call) => call.url.endsWith("/git/refs"));
    expect(JSON.parse(String(branchCall?.init?.body))).toEqual({
      ref: `refs/heads/${payload.branch}`,
      sha: "headsha",
    });

    const puts = calls.filter((call) => call.init?.method === "PUT");
    expect(puts).toHaveLength(2);
    const sourcePut = puts[0];
    expect(sourcePut?.url).toBe(
      `https://api.github.com/repos/solar-42/fddm/contents/data/sources/${SOURCE_ID}.json`,
    );
    const sourceBody = JSON.parse(String(sourcePut?.init?.body)) as {
      content: string;
      branch: string;
      message: string;
      sha?: string;
    };
    expect(sourceBody.sha).toBeUndefined();
    expect(sourceBody.branch).toBe(payload.branch);
    expect(sourceBody.message).toBe("资料修正: 长春站巡演 (r5→r6)");
    const sourceText = Buffer.from(sourceBody.content, "base64").toString("utf8");
    expect(sourceText.endsWith("\n")).toBe(true);
    expect((JSON.parse(sourceText) as { id: string }).id).toBe(SOURCE_ID);

    const eventPut = puts[1];
    expect(eventPut?.url).toBe(`https://api.github.com/repos/solar-42/fddm/contents/data/events/${EVENT_ID}.json`);
    const eventBody = JSON.parse(String(eventPut?.init?.body)) as { content: string; sha: string };
    expect(eventBody.sha).toBe("eventsha");
    const eventText = Buffer.from(eventBody.content, "base64").toString("utf8");
    expect(eventText).toContain('"revision": 6');
    expect(eventText).toContain("上海");

    const prCall = calls.find((call) => call.url.endsWith("/pulls"));
    const prBody = JSON.parse(String(prCall?.init?.body)) as { title: string; head: string; base: string; body: string };
    expect(prBody.title).toBe("资料修正：长春站巡演");
    expect(prBody.head).toBe(payload.branch);
    expect(prBody.base).toBe("main");
    expect(prBody.body).toBe(PR_BODY);
  });

  it("rejects validation failures with 422 and a machine code", async () => {
    const { fetch: upstream, calls } = githubRoutes();
    const app = createApiApp({ fetchUpstream: upstream, now: () => CLOCK });
    const res = await app.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), record: { ...AFTER_RECORD, revision: 5 } }),
      APP_ENV,
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "invalid_contribution", code: "revision_not_bumped" });
    expect(calls.some((call) => call.init?.method === "PUT")).toBe(false);
    expect(calls.some((call) => call.url.endsWith("/pulls"))).toBe(false);
  });

  it("returns 404 when the upstream event file is missing", async () => {
    const { fetch: upstream } = githubRoutes({ eventFileMissing: true });
    const app = createApiApp({ fetchUpstream: upstream, now: () => CLOCK });
    const res = await app.request("/api/gh/contribute", post(contributeBody()), APP_ENV);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "record_not_found" });
  });

  it("enforces turnstile when a secret is configured", async () => {
    const env: ApiEnv = { ...APP_ENV, TURNSTILE_SECRET: "ts_secret" };
    const failing = githubRoutes({ siteverify: "fail" });
    const app = createApiApp({ fetchUpstream: failing.fetch, now: () => CLOCK });
    const denied = await app.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), turnstileToken: "token" }),
      env,
    );
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "turnstile_failed" });
    expect(failing.calls.some((call) => call.url.includes("api.github.com"))).toBe(false);

    resetGhAppTokenCache();
    const passing = githubRoutes({ siteverify: "ok" });
    const app2 = createApiApp({ fetchUpstream: passing.fetch, now: () => CLOCK });
    const accepted = await app2.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), turnstileToken: "token" }),
      env,
    );
    expect(accepted.status).toBe(201);
  });

  it("allows 3 contributions per hour per ip when the KV is bound", async () => {
    const store = new Map<string, string>();
    const kv: RateLimitKV = {
      get: async (key) => store.get(key) ?? null,
      put: async (key, value) => {
        store.set(key, value);
      },
    };
    const env: ApiEnv = { RATE_LIMIT: kv };
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch, now: () => CLOCK });
    for (let index = 0; index < 3; index += 1) {
      const res = await app.request("/api/gh/contribute", post({}, { "CF-Connecting-IP": "203.0.113.7" }), env);
      expect(res.status).toBe(400);
    }
    const blocked = await app.request("/api/gh/contribute", post({}, { "CF-Connecting-IP": "203.0.113.7" }), env);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "rate_limited" });
    const otherIp = await app.request("/api/gh/contribute", post({}, { "CF-Connecting-IP": "203.0.113.8" }), env);
    expect(otherIp.status).toBe(400);
  });

  it("returns 503 when the GitHub App is not configured", async () => {
    const app = createApiApp({ fetchUpstream: routedFetch([]).fetch, now: () => CLOCK });
    const res = await app.request("/api/gh/contribute", post(contributeBody()), {});
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "bot_not_configured" });
  });

  it("requires the title prefix to match the validated scenario", async () => {
    const badPrefixApp = createApiApp({ fetchUpstream: githubRoutes().fetch, now: () => CLOCK });
    const badPrefix = await badPrefixApp.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), title: "更新资料：长春站巡演" }),
      APP_ENV,
    );
    expect(badPrefix.status).toBe(422);
    expect(await badPrefix.json()).toEqual({ error: "invalid_title_prefix" });

    resetGhAppTokenCache();
    const mismatchApp = createApiApp({ fetchUpstream: githubRoutes().fetch, now: () => CLOCK });
    const mismatch = await mismatchApp.request(
      "/api/gh/contribute",
      post({ ...contributeBody(), title: "视频补充：长春站巡演" }),
      APP_ENV,
    );
    expect(mismatch.status).toBe(422);
    expect(await mismatch.json()).toEqual({ error: "title_prefix_mismatch" });
  });
});
```

- [ ] **Step 5: 运行测试确认失败**

Run: `pnpm --filter @nexttimeplayer/api exec vitest run src/__tests__/ghContribute.test.ts`
Expected: FAIL（路由 404，`response.status` 与断言不符）。

- [ ] **Step 6: 在 gh.ts 追加实现**

对 T2 生成的 `packages/api/src/gh.ts` 做三处追加（其余内容不动）：

1. 文件顶部 import 区追加：

```ts
import {
  bytesToBase64,
  contributionSourceRecordSchema,
  eventRecordSchema,
  prettyRecordJson,
  validateContributionRecords,
} from "@nexttimeplayer/shared";
import {
  GhAppError,
  createBranch,
  createPullRequest,
  getInstallationToken,
  getMainHeadSha,
  getRepoFile,
  putRepoFile,
} from "./ghApp";
```

2. 在 `pullCreateSchema` 定义之后追加：

```ts
const contributeSchema = z.object({
  record: z.unknown(),
  sourceRecord: z.unknown(),
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(60_000),
  turnstileToken: z.string().max(2048).default(""),
  statement: z.string().max(2000).default(""),
});

async function verifyTurnstile(
  fetchUpstream: typeof fetch,
  secret: string,
  token: string,
  ip: string,
): Promise<boolean> {
  if (token === "") return false;
  const form = new URLSearchParams({ secret, response: token });
  if (ip !== "unknown") form.set("remoteip", ip);
  try {
    const res = await fetchUpstream("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    });
    if (res.status !== 200) return false;
    const payload = (await res.json()) as { success?: unknown };
    return payload.success === true;
  } catch {
    return false;
  }
}

async function kvUnderLimit(env: ApiEnv, ip: string): Promise<boolean> {
  const kv = env.RATE_LIMIT;
  if (kv === undefined) return true;
  const key = `contrib:${ip}`;
  let raw: string | null;
  try {
    raw = await kv.get(key);
  } catch {
    return true;
  }
  const parsed = raw === null ? 0 : Number(raw);
  const count = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  if (count >= 3) return false;
  try {
    await kv.put(key, String(count + 1), { expirationTtl: 3600 });
  } catch {
    // KV 写入失败不阻塞贡献，限流属尽力而为
  }
  return true;
}
```

3. 在 `mountGhRoutes` 内、`app.post("/api/gh/pulls", ...)` 之后追加：

```ts
  app.post("/api/gh/contribute", async (c) => {
    const env = c.env;
    const ip = ipOf(c.req.raw);
    if (!(await kvUnderLimit(env, ip))) return jsonError(429, "rate_limited");

    const body = await readJsonBody(c, contributeSchema);
    if (body instanceof Response) return body;

    const secret = env.TURNSTILE_SECRET;
    if (secret !== undefined && secret !== "" && !(await verifyTurnstile(fetchUpstream, secret, body.turnstileToken, ip))) {
      return jsonError(403, "turnstile_failed");
    }

    const eventParsed = eventRecordSchema.safeParse(body.record);
    const sourceParsed = contributionSourceRecordSchema.safeParse(body.sourceRecord);
    if (!eventParsed.success || !sourceParsed.success) return jsonError(400, "invalid_body");
    const record = eventParsed.data;
    const sourceRecord = sourceParsed.data;
    if (!/^(资料修正|视频补充)：/.test(body.title)) return jsonError(422, "invalid_title_prefix");

    const ghDeps = { fetchUpstream, now };
    let token: string;
    try {
      token = await getInstallationToken(env, ghDeps);
    } catch (error) {
      if (error instanceof GhAppError && error.code === "app_not_configured") return jsonError(503, "bot_not_configured");
      return jsonError(502, "github_unreachable");
    }

    try {
      const currentFile = await getRepoFile(token, `data/events/${record.id}.json`, ghDeps);
      if (currentFile === null) return jsonError(404, "record_not_found");
      let currentJson: unknown;
      try {
        currentJson = JSON.parse(currentFile.content);
      } catch {
        return jsonError(502, "upstream_invalid_record");
      }
      const currentParsed = eventRecordSchema.safeParse(currentJson);
      if (!currentParsed.success) return jsonError(502, "upstream_invalid_record");

      const verdict = validateContributionRecords({ before: currentParsed.data, after: record, sourceRecord });
      if (!verdict.ok) {
        return Response.json({ error: "invalid_contribution", code: verdict.code }, { status: 422 });
      }
      const expectedPrefix = verdict.scenario === "video" ? "视频补充：" : "资料修正：";
      if (!body.title.startsWith(expectedPrefix)) return jsonError(422, "title_prefix_mismatch");

      const collision = await getRepoFile(token, `data/sources/${sourceRecord.id}.json`, ghDeps);
      if (collision !== null) return jsonError(409, "source_exists");

      const branch = `bot/contribute/${record.id.slice(0, 8)}-${now()}`;
      const label = verdict.scenario === "video" ? "视频补充" : "资料修正";
      const message = `${label}: ${record.data.title} (r${currentParsed.data.revision}→r${record.revision})`;
      const sourceBody = bytesToBase64(new TextEncoder().encode(prettyRecordJson(sourceRecord)));
      const eventBody = bytesToBase64(new TextEncoder().encode(prettyRecordJson(record)));
      const headSha = await getMainHeadSha(token, ghDeps);
      await createBranch(token, branch, headSha, ghDeps);
      await putRepoFile(
        token,
        { path: `data/sources/${sourceRecord.id}.json`, contentBase64: sourceBody, message, branch },
        ghDeps,
      );
      await putRepoFile(
        token,
        { path: `data/events/${record.id}.json`, contentBase64: eventBody, message, branch, sha: currentFile.sha },
        ghDeps,
      );
      const pr = await createPullRequest(token, { title: body.title, body: body.body, head: branch }, ghDeps);
      return Response.json({ prUrl: pr.htmlUrl, prNumber: pr.number, branch }, { status: 201 });
    } catch (error) {
      if (error instanceof GhAppError) {
        return error.code === "upstream_unreachable" ? jsonError(502, "github_unreachable") : jsonError(502, "github_rejected");
      }
      throw error;
    }
  });
```

实现要点（不得偏离）：
- 校验顺序固定为 **KV 限流 → body 解析 → Turnstile → schema → GitHub**；KV 在解析前，保证滥发不烧 GitHub 配额。
- Worker 侧一次性校验 `record`/`sourceRecord` 的 schema 与白名单 diff（`validateContributionRecords`），CI 仍是权威。
- 分支落在上游仓库 `solar-42/fddm`（R6，`head` 不带 owner 前缀）；source 文件先写、event 文件后写（event 携带 `sha` 更新）。
- 不记录任何 token、正文或私钥；返回体仅 `{prUrl, prNumber, branch}`。

- [ ] **Step 7: 运行测试与 typecheck**

Run: `pnpm --filter @nexttimeplayer/api exec vitest run src/__tests__/ghApp.test.ts src/__tests__/ghContribute.test.ts`
Expected: PASS（9 + 7 个用例全绿）。

Run: `pnpm --filter @nexttimeplayer/api test && pnpm --filter @nexttimeplayer/api typecheck`
Expected: EXIT 0（既有 bili/catalog/gh 透传用例不回归）。

- [ ] **Step 8: 提交**

```bash
git add packages/api/src/ghApp.ts packages/api/src/gh.ts packages/api/src/__tests__/ghApp.test.ts packages/api/src/__tests__/ghContribute.test.ts
git commit -m "feat: 新增 GitHub App 无账号代提交端点"
```

---

### Task 4: Web Device Flow 认证（client + token 存储 + GET /user）

**Files:**
- Create: `apps/web/src/lib/contribution/auth.ts`
- Test: `apps/web/src/__tests__/contributionAuth.test.ts`

**Interfaces:**
- Consumes: T2 端点 `POST /api/gh/device-code`、`POST /api/gh/device-token`（透传 GitHub OAuth Device Flow）。
- Produces（T7/T8 表单直接使用）:
  - `githubClientId(): string | null`（读 `import.meta.env.VITE_GITHUB_CLIENT_ID`）。
  - `githubAuth.startDeviceFlow(clientId): Promise<DeviceCodeGrant>`，`DeviceCodeGrant = {device_code, user_code, verification_uri, expires_in, interval}`。
  - `githubAuth.pollDeviceToken({clientId, deviceCode, intervalSeconds, signal?, sleep?}): Promise<string>`（`sleep` 可注入，测试不真等；`authorization_pending` 继续、`slow_down` 间隔 +5s、`expired_token`/`access_denied`/`aborted` 抛 `DeviceFlowError`）。
  - `githubAuth.fetchViewerLogin(token): Promise<string>`（浏览器直连 `api.github.com/user`；401 → `DeviceFlowError code:"invalid_token"`）。
  - `tokenStorage.read()/save(token, remember)/clear()`：默认 `sessionStorage`，「记住」写 `localStorage`（§8.2）；存储不可用时静默降级（只读回 null）。
  - `DeviceFlowError { code: "expired_token" | "access_denied" | "invalid_token" | "aborted" | "upstream" }`。
- 安全：token 只存浏览器 Storage（键 `ntp.github.token` / `ntp.github.token.persist`），绝不写入日志或 IndexedDB。

- [ ] **Step 1: 写失败测试**

`apps/web/src/__tests__/contributionAuth.test.ts`：

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceFlowError, githubAuth, githubClientId, tokenStorage } from "../lib/contribution/auth";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  tokenStorage.clear();
});

describe("githubClientId", () => {
  it("returns the env client id or null", () => {
    expect(githubClientId()).toBeNull();
    vi.stubEnv("VITE_GITHUB_CLIENT_ID", "cid-123");
    expect(githubClientId()).toBe("cid-123");
    vi.stubEnv("VITE_GITHUB_CLIENT_ID", "");
    expect(githubClientId()).toBeNull();
  });
});

describe("githubAuth.startDeviceFlow", () => {
  it("posts client_id and public_repo scope through the worker proxy", async () => {
    const grant = {
      device_code: "dc",
      user_code: "ABCD-1234",
      verification_uri: "https://github.com/login/device",
      expires_in: 900,
      interval: 5,
    };
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(grant));
    vi.stubGlobal("fetch", fetchMock);
    await expect(githubAuth.startDeviceFlow("cid-123")).resolves.toEqual(grant);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/gh/device-code");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ client_id: "cid-123", scope: "public_repo" });
  });

  it("rejects unexpected payloads", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ device_code: 1 })));
    await expect(githubAuth.startDeviceFlow("cid")).rejects.toMatchObject({ code: "upstream" });
  });
});

describe("githubAuth.pollDeviceToken", () => {
  it("polls through authorization_pending and slow_down with injected sleep", async () => {
    const responses: Array<Record<string, unknown>> = [
      { error: "authorization_pending" },
      { error: "slow_down" },
      { access_token: "ghu_1", token_type: "bearer", scope: "public_repo" },
    ];
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(responses.shift()));
    vi.stubGlobal("fetch", fetchMock);
    const delays: number[] = [];
    const token = await githubAuth.pollDeviceToken({
      clientId: "cid",
      deviceCode: "dc",
      intervalSeconds: 5,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    expect(token).toBe("ghu_1");
    expect(delays).toEqual([5000, 5000, 10000]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const sent = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, string>;
    expect(sent.grant_type).toBe("urn:ietf:params:oauth:grant-type:device_code");
    expect(sent.device_code).toBe("dc");
  });

  it("throws typed errors for expired and denied grants", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ error: "expired_token" })));
    await expect(
      githubAuth.pollDeviceToken({ clientId: "cid", deviceCode: "dc", intervalSeconds: 5, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: "expired_token" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ error: "access_denied" })));
    await expect(
      githubAuth.pollDeviceToken({ clientId: "cid", deviceCode: "dc", intervalSeconds: 5, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: "access_denied" });
  });

  it("stops before the first poll when the signal is already aborted", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ access_token: "ghu_1" }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    await expect(
      githubAuth.pollDeviceToken({
        clientId: "cid",
        deviceCode: "dc",
        intervalSeconds: 5,
        signal: controller.signal,
        sleep: async () => {},
      }),
    ).rejects.toBeInstanceOf(DeviceFlowError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("githubAuth.fetchViewerLogin", () => {
  it("reads the login with a bearer token", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ login: "octocat" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(githubAuth.fetchViewerLogin("ghu_1")).resolves.toBe("octocat");
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.github.com/user");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer ghu_1" });
  });

  it("maps 401 to invalid_token", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("no", { status: 401 })));
    await expect(githubAuth.fetchViewerLogin("bad")).rejects.toMatchObject({ code: "invalid_token" });
  });
});

describe("tokenStorage", () => {
  it("defaults to sessionStorage", () => {
    tokenStorage.save("ghu_session", false);
    expect(tokenStorage.read()).toBe("ghu_session");
    expect(sessionStorage.getItem("ntp.github.token")).toBe("ghu_session");
    expect(localStorage.getItem("ntp.github.token.persist")).toBeNull();
  });

  it("persists to localStorage when remembering and moves between stores", () => {
    tokenStorage.save("ghu_persist", true);
    expect(tokenStorage.read()).toBe("ghu_persist");
    expect(localStorage.getItem("ntp.github.token.persist")).toBe("ghu_persist");
    expect(sessionStorage.getItem("ntp.github.token")).toBeNull();
    tokenStorage.save("ghu_session", false);
    expect(localStorage.getItem("ntp.github.token.persist")).toBeNull();
    expect(tokenStorage.read()).toBe("ghu_session");
  });

  it("clears both stores", () => {
    tokenStorage.save("ghu_1", true);
    tokenStorage.clear();
    expect(tokenStorage.read()).toBeNull();
    expect(sessionStorage.getItem("ntp.github.token")).toBeNull();
    expect(localStorage.getItem("ntp.github.token.persist")).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionAuth.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 auth.ts**

`apps/web/src/lib/contribution/auth.ts`：

```ts
import { z } from "zod";

const PROXY_TIMEOUT_MS = 10_000;

export class DeviceFlowError extends Error {
  constructor(
    public readonly code: "expired_token" | "access_denied" | "invalid_token" | "aborted" | "upstream",
    message: string,
  ) {
    super(message);
    this.name = "DeviceFlowError";
  }
}

const deviceCodeSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  verification_uri: z.string().min(1),
  expires_in: z.number().int().positive(),
  interval: z.number().int().positive(),
});
export type DeviceCodeGrant = z.infer<typeof deviceCodeSchema>;

const deviceTokenResponseSchema = z.object({
  access_token: z.string().optional(),
  token_type: z.string().optional(),
  scope: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export function githubClientId(): string | null {
  const value: unknown = import.meta.env.VITE_GITHUB_CLIENT_ID;
  return typeof value === "string" && value !== "" ? value : null;
}

export interface PollDeviceTokenOptions {
  clientId: string;
  deviceCode: string;
  intervalSeconds: number;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export const githubAuth = {
  async startDeviceFlow(clientId: string): Promise<DeviceCodeGrant> {
    const res = await fetch("/api/gh/device-code", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: clientId, scope: "public_repo" }),
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
    if (!res.ok) throw new DeviceFlowError("upstream", `device-code -> HTTP ${res.status}`);
    const parsed = deviceCodeSchema.safeParse(await res.json());
    if (!parsed.success) throw new DeviceFlowError("upstream", "device-code 响应格式无效");
    return parsed.data;
  },

  async pollDeviceToken(options: PollDeviceTokenOptions): Promise<string> {
    const sleep = options.sleep ?? defaultSleep;
    let intervalMs = options.intervalSeconds * 1000;
    for (;;) {
      if (options.signal?.aborted === true) throw new DeviceFlowError("aborted", "已取消授权");
      await sleep(intervalMs);
      if (options.signal?.aborted === true) throw new DeviceFlowError("aborted", "已取消授权");
      const res = await fetch("/api/gh/device-token", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          client_id: options.clientId,
          device_code: options.deviceCode,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        }),
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      });
      if (!res.ok) throw new DeviceFlowError("upstream", `device-token -> HTTP ${res.status}`);
      const parsed = deviceTokenResponseSchema.safeParse(await res.json());
      if (!parsed.success) throw new DeviceFlowError("upstream", "device-token 响应格式无效");
      const payload = parsed.data;
      if (payload.access_token !== undefined && payload.access_token !== "") return payload.access_token;
      if (payload.error === "authorization_pending") continue;
      if (payload.error === "slow_down") {
        intervalMs += 5_000;
        continue;
      }
      if (payload.error === "expired_token") throw new DeviceFlowError("expired_token", "授权码已过期，请重新发起");
      if (payload.error === "access_denied") throw new DeviceFlowError("access_denied", "已拒绝授权");
      throw new DeviceFlowError("upstream", `device-token 失败：${payload.error ?? "unknown"}`);
    }
  },

  async fetchViewerLogin(token: string): Promise<string> {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "NextTimePlayer",
      },
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
    if (res.status === 401) throw new DeviceFlowError("invalid_token", "GitHub 令牌无效或已过期");
    if (!res.ok) throw new DeviceFlowError("upstream", `user -> HTTP ${res.status}`);
    const body = (await res.json()) as { login?: unknown };
    if (typeof body.login !== "string" || body.login === "") {
      throw new DeviceFlowError("upstream", "user 响应缺少 login");
    }
    return body.login;
  },
};

const SESSION_KEY = "ntp.github.token";
const PERSIST_KEY = "ntp.github.token.persist";

function safeGet(storage: () => Storage, key: string): string | null {
  try {
    const value = storage().getItem(key);
    return value !== null && value !== "" ? value : null;
  } catch {
    return null;
  }
}

function safeSet(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // 隐私模式等场景存储不可用时静默降级
  }
}

export const tokenStorage = {
  read(): string | null {
    return safeGet(() => sessionStorage, SESSION_KEY) ?? safeGet(() => localStorage, PERSIST_KEY);
  },
  save(token: string, remember: boolean): void {
    if (remember) {
      safeSet(() => localStorage, PERSIST_KEY, token);
      safeSet(() => sessionStorage, SESSION_KEY, null);
    } else {
      safeSet(() => sessionStorage, SESSION_KEY, token);
      safeSet(() => localStorage, PERSIST_KEY, null);
    }
  },
  clear(): void {
    safeSet(() => sessionStorage, SESSION_KEY, null);
    safeSet(() => localStorage, PERSIST_KEY, null);
  },
};
```

- [ ] **Step 4: 运行测试与 typecheck**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionAuth.test.ts`
Expected: PASS（9 个用例全绿）。

Run: `pnpm --filter web typecheck`
Expected: EXIT 0。

- [ ] **Step 5: 提交**

```bash
git add apps/web/src/lib/contribution/auth.ts apps/web/src/__tests__/contributionAuth.test.ts
git commit -m "feat: 新增 GitHub Device Flow 认证客户端与令牌存储"
```

---

### Task 5: 署名路径（浏览器直连 + 八步 PR 编排 + 四段模板）

**Files:**
- Create: `apps/web/src/lib/contribution/prTemplate.ts`
- Create: `apps/web/src/lib/contribution/githubDirect.ts`
- Create: `apps/web/src/lib/contribution/submitGithub.ts`
- Test: `apps/web/src/__tests__/contributionSubmit.test.ts`

**Interfaces:**
- Consumes: T1 `CORRECTION_PATHS` / `sameJson` / `ContributionPlan` / `prettyRecordJson` / `bytesToBase64` / `eventRecordSchema`；T4 token（调用方传入）；T2 `POST /api/gh/pulls` 代理。
- Produces（T7/T8 使用）:
  - `prTemplate.ts`：`contributionPrTitle(scenario, eventTitle): string`（`资料修正：`/`视频补充：`）；`contributionPrBody(input: PrTemplateInput): string`（四段：修改内容 / 来源与权利依据 / 验证方式 / 贡献者声明；bot 通道第四段写 `贡献者：{署名|匿名}（未验证）`，github 通道写 `贡献者：@{login}（GitHub 账户提交）`）；`correctionChangeLines(before, after): Array<{path, before, after}>`。
  - `githubDirect.ts`：`getUpstreamEventFile(token, eventId)`、`ensureFork(token, login, deps?)`（创建后轮询 ≤30s，sleep 注入）、`syncFork`、`getForkFileSha`、`createForkBranch`、`putForkFile`、`createPullViaProxy`（409 → 专用错误）、`getPullState(prNumber)`（公开 GET，无 token；返回 `{state, merged, mergeable: boolean | null}`）、`GitHubDirectError { code }`。
  - `submitGithub.ts`：`submitSignedContribution(input): Promise<{prNumber, prUrl, branch}>`，八步顺序：基线 sha 校验 → ensureFork → syncFork → forkSha 比对（不一致重试一次）→ 建分支 `contribute/evt-{id前8位}-{ts}` → 双文件 PUT → 建 PR（head `{login}:{branch}`）→ mergeable 检查；`ContributionSubmitError { code: "baseline_changed" | "record_missing" | "fork_conflict" | "fork_timeout" | "merge_conflict" | "network" }`。
  - 文案（§8.4 逐字）：基线变化 409 →「资料已更新，请刷新当前记录后重新编辑」；mergeable=false →「与最新资料存在冲突，请刷新后重试」。
- 安全：token 仅作为 `Authorization` 头发往 `api.github.com` 与本站 `/api/gh/pulls`，不写日志；公开 PR 状态查询不带 token。

- [ ] **Step 1: 写失败测试**

`apps/web/src/__tests__/contributionSubmit.test.ts`：

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  contributionPrBody,
  contributionPrTitle,
  correctionChangeLines,
} from "../lib/contribution/prTemplate";
import { GitHubDirectError, getPullState } from "../lib/contribution/githubDirect";
import { ContributionSubmitError, submitSignedContribution } from "../lib/contribution/submitGithub";

afterEach(() => {
  vi.unstubAllGlobals();
});

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE_ID = "22222222-2222-4222-8222-222222222222";
const NOW_TEXT = "2026-12-11T00:00:00Z";
const CLOCK = Date.parse(NOW_TEXT);

const CURRENT_RECORD = {
  schemaVersion: 2,
  id: EVENT_ID,
  kind: "event",
  revision: 5,
  updatedAt: "2026-01-01T00:00:00.000Z",
  sources: [{ sourceId: "33333333-3333-4333-8333-333333333333", locator: "sheet=123", fields: ["/data"] }],
  data: {
    title: "长春站巡演",
    artistIds: ["44444444-4444-4444-8444-444444444444"],
    performanceType: "livehouse",
    originalType: "original",
    status: "confirmed",
    time: { date: "2026-03-01", startsAt: "19:30", timeZone: "Asia/Shanghai" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "示例场馆", address: null },
    setlistStatus: "draft",
    setlist: [],
    links: [],
  },
};

const AFTER_RECORD = {
  ...CURRENT_RECORD,
  revision: 6,
  updatedAt: NOW_TEXT,
  sources: [
    ...CURRENT_RECORD.sources,
    { sourceId: SOURCE_ID, locator: "来源：巡演群公告截图", fields: ["/data/location/city"] },
  ],
  data: { ...CURRENT_RECORD.data, location: { ...CURRENT_RECORD.data.location, city: "上海" } },
};

const SOURCE_RECORD = {
  schemaVersion: 1,
  id: SOURCE_ID,
  kind: "source",
  revision: 1,
  updatedAt: NOW_TEXT,
  sources: [],
  data: {
    title: "用户提交修正",
    sourceType: "community",
    url: null,
    retrievedAt: NOW_TEXT,
    contentAsOf: null,
    licenseNotice: null,
    artifactSha256: null,
  },
};

const PLAN = { scenario: "correction", eventRecord: AFTER_RECORD, sourceRecord: SOURCE_RECORD, changedFields: ["/data/location/city"] };

const UPSTREAM_B64 = Buffer.from(`${JSON.stringify(CURRENT_RECORD, null, 2)}\n`, "utf8").toString("base64");

type Route = {
  match: (url: string, init?: RequestInit) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((entry) => entry.match(url, init));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

function happyRoutes(overrides: { upstreamSha?: string; forkShas?: string[]; prStatus?: number; mergeable?: boolean | null } = {}) {
  let forkShaIndex = 0;
  const forkShas = overrides.forkShas ?? ["base1"];
  return routedFetch([
    // 上游基线
    {
      match: (url) => url.includes(`/repos/solar-42/fddm/contents/data/events/${EVENT_ID}.json`),
      handle: () => Response.json({ sha: overrides.upstreamSha ?? "base1", content: UPSTREAM_B64 }),
    },
    // fork 存在性
    { match: (url) => url === "https://api.github.com/repos/octocat/fddm", handle: () => Response.json({}) },
    // merge-upstream
    {
      match: (url) => url === "https://api.github.com/repos/octocat/fddm/merge-upstream",
      handle: () => Response.json({ merged: true }),
    },
    // fork 内 event 文件 sha
    {
      match: (url) => url.includes(`/repos/octocat/fddm/contents/data/events/${EVENT_ID}.json`),
      handle: () => {
        const sha = forkShas[Math.min(forkShaIndex, forkShas.length - 1)] ?? "base1";
        forkShaIndex += 1;
        return Response.json({ sha, content: UPSTREAM_B64 });
      },
    },
    // fork 建分支
    {
      match: (url) => url === "https://api.github.com/repos/octocat/fddm/git/refs",
      handle: () => Response.json({}, { status: 201 }),
    },
    // fork 双文件 PUT
    {
      match: (url, init) => url.includes("/repos/octocat/fddm/contents/data/sources/") && init?.method === "PUT",
      handle: () => Response.json({}, { status: 201 }),
    },
    {
      match: (url, init) => url.includes("/repos/octocat/fddm/contents/data/events/") && init?.method === "PUT",
      handle: () => Response.json({}, { status: 200 }),
    },
    // PR 代理
    {
      match: (url, init) => url === "/api/gh/pulls" && init?.method === "POST",
      handle: () =>
        overrides.prStatus !== undefined
          ? new Response("conflict", { status: overrides.prStatus })
          : Response.json({ number: 42, html_url: "https://github.com/solar-42/fddm/pull/42" }, { status: 201 }),
    },
    // PR 状态
    {
      match: (url) => url === "https://api.github.com/repos/solar-42/fddm/pulls/42",
      handle: () =>
        Response.json({
          state: "open",
          merged: false,
          mergeable: overrides.mergeable === undefined ? true : overrides.mergeable,
        }),
    },
  ]);
}

const SUBMIT_ARGS = {
  token: "ghu_test",
  login: "octocat",
  plan: PLAN,
  baselineSha: "base1",
  title: "资料修正：长春站巡演",
  body: "四段正文",
  now: () => CLOCK,
};

describe("prTemplate", () => {
  it("builds titles per scenario", () => {
    expect(contributionPrTitle("correction", "长春站巡演")).toBe("资料修正：长春站巡演");
    expect(contributionPrTitle("video", "长春站巡演")).toBe("视频补充：长春站巡演");
  });

  it("lists only whitelisted correction changes", () => {
    expect(correctionChangeLines(CURRENT_RECORD, AFTER_RECORD)).toEqual([
      { path: "/data/location/city", before: "长春", after: "上海" },
    ]);
  });

  it("renders the four sections for the github channel", () => {
    const body = contributionPrBody({
      scenario: "correction",
      changes: correctionChangeLines(CURRENT_RECORD, AFTER_RECORD),
      link: null,
      statement: "巡演群公告截图",
      evidenceUrl: "https://example.com/notice",
      channel: "github",
      githubLogin: "octocat",
      attribution: null,
    });
    expect(body).toContain("## 修改内容");
    expect(body).toContain("- `/data/location/city`: 长春 → 上海");
    expect(body).toContain("## 来源与权利依据");
    expect(body).toContain("巡演群公告截图");
    expect(body).toContain("佐证链接：https://example.com/notice");
    expect(body).toContain("## 验证方式");
    expect(body).toContain("## 贡献者声明");
    expect(body).toContain("贡献者：@octocat（GitHub 账户提交）");
  });

  it("renders the video line and the bot attribution line", () => {
    const body = contributionPrBody({
      scenario: "video",
      changes: [],
      link: { label: "全场录像", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/" },
      statement: "粉丝录制，已获授权转载",
      evidenceUrl: null,
      channel: "bot",
      githubLogin: null,
      attribution: "云村老张",
    });
    expect(body).toContain("- 新增视频链接：[全场录像](https://www.bilibili.com/video/BV1Md4y1T7VW/)");
    expect(body).toContain("贡献者：云村老张（未验证）");
    const anonymous = contributionPrBody({
      scenario: "correction",
      changes: [{ path: "/data/location/city", before: null, after: "上海" }],
      link: null,
      statement: "公告截图",
      evidenceUrl: null,
      channel: "bot",
      githubLogin: null,
      attribution: null,
    });
    expect(anonymous).toContain("贡献者：匿名（未验证）");
    expect(anonymous).toContain("- `/data/location/city`: （空） → 上海");
  });
});

describe("submitSignedContribution", () => {
  it("runs the eight-step fork flow and returns the PR", async () => {
    const { fetch: upstream, calls } = happyRoutes();
    vi.stubGlobal("fetch", upstream);
    const result = await submitSignedContribution(SUBMIT_ARGS);
    expect(result).toEqual({
      prNumber: 42,
      prUrl: "https://github.com/solar-42/fddm/pull/42",
      branch: `contribute/evt-${EVENT_ID.slice(0, 8)}-${CLOCK}`,
    });

    const branchCall = calls.find((call) => call.url === "https://api.github.com/repos/octocat/fddm/git/refs");
    expect(JSON.parse(String(branchCall?.init?.body))).toEqual({
      ref: `refs/heads/${result.branch}`,
      sha: "base1",
    });
    const puts = calls.filter((call) => call.init?.method === "PUT");
    expect(puts).toHaveLength(2);
    expect(puts[0]?.url).toContain(`/data/sources/${SOURCE_ID}.json`);
    const sourceSent = JSON.parse(String(puts[0]?.init?.body)) as { sha?: string; branch: string };
    expect(sourceSent.sha).toBeUndefined();
    expect(puts[1]?.url).toContain(`/data/events/${EVENT_ID}.json`);
    const eventSent = JSON.parse(String(puts[1]?.init?.body)) as { sha: string };
    expect(eventSent.sha).toBe("base1");
    const prCall = calls.find((call) => call.url === "/api/gh/pulls");
    expect(JSON.parse(String(prCall?.init?.body))).toMatchObject({
      title: "资料修正：长春站巡演",
      head: `octocat:${result.branch}`,
      base: "main",
    });
  });

  it("refuses to submit when the upstream baseline moved", async () => {
    const { fetch: upstream, calls } = happyRoutes({ upstreamSha: "base2" });
    vi.stubGlobal("fetch", upstream);
    await expect(submitSignedContribution(SUBMIT_ARGS)).rejects.toMatchObject({
      code: "baseline_changed",
      message: "资料已更新，请刷新当前记录后重新编辑",
    });
    expect(calls.some((call) => call.url.includes("/merge-upstream"))).toBe(false);
  });

  it("creates the fork and polls until it exists", async () => {
    let forkLookups = 0;
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.includes(`/repos/solar-42/fddm/contents/data/events/${EVENT_ID}.json`),
        handle: () => Response.json({ sha: "base1", content: UPSTREAM_B64 }),
      },
      { match: (url) => url === "https://api.github.com/repos/solar-42/fddm/forks", handle: () => Response.json({}, { status: 202 }) },
      {
        match: (url) => url === "https://api.github.com/repos/octocat/fddm",
        handle: () => {
          forkLookups += 1;
          return forkLookups < 3 ? new Response("not found", { status: 404 }) : Response.json({});
        },
      },
      { match: (url) => url === "https://api.github.com/repos/octocat/fddm/merge-upstream", handle: () => Response.json({ merged: true }) },
      {
        match: (url) => url.includes(`/repos/octocat/fddm/contents/data/events/${EVENT_ID}.json`),
        handle: () => Response.json({ sha: "base1", content: UPSTREAM_B64 }),
      },
      { match: (url) => url === "https://api.github.com/repos/octocat/fddm/git/refs", handle: () => Response.json({}, { status: 201 }) },
      { match: (url, init) => url.includes("/repos/octocat/fddm/contents/data/") && init?.method === "PUT", handle: () => Response.json({}, { status: 201 }) },
      { match: (url) => url === "/api/gh/pulls", handle: () => Response.json({ number: 42, html_url: "https://github.com/solar-42/fddm/pull/42" }, { status: 201 }) },
      { match: (url) => url === "https://api.github.com/repos/solar-42/fddm/pulls/42", handle: () => Response.json({ state: "open", merged: false, mergeable: true }) },
    ]);
    vi.stubGlobal("fetch", upstream);
    const sleeps: number[] = [];
    const result = await submitSignedContribution({
      ...SUBMIT_ARGS,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(result.prNumber).toBe(42);
    expect(forkLookups).toBe(3);
    expect(sleeps.length).toBe(2);
  });

  it("retries the fork sync once, then fails as fork_conflict when the sha still differs", async () => {
    const { fetch: upstream, calls } = happyRoutes({ forkShas: ["stale", "stale"] });
    vi.stubGlobal("fetch", upstream);
    await expect(submitSignedContribution(SUBMIT_ARGS)).rejects.toMatchObject({ code: "fork_conflict" });
    const syncCalls = calls.filter((call) => call.url.endsWith("/merge-upstream"));
    expect(syncCalls).toHaveLength(2);
    expect(calls.some((call) => call.init?.method === "PUT")).toBe(false);
  });

  it("maps a proxied 409 to the refresh prompt", async () => {
    const { fetch: upstream } = happyRoutes({ prStatus: 409 });
    vi.stubGlobal("fetch", upstream);
    await expect(submitSignedContribution(SUBMIT_ARGS)).rejects.toMatchObject({
      code: "baseline_changed",
      message: "资料已更新，请刷新当前记录后重新编辑",
    });
  });

  it("rejects when GitHub reports the PR as unmergeable", async () => {
    const { fetch: upstream } = happyRoutes({ mergeable: false });
    vi.stubGlobal("fetch", upstream);
    await expect(submitSignedContribution(SUBMIT_ARGS)).rejects.toMatchObject({
      code: "merge_conflict",
      message: "与最新资料存在冲突，请刷新后重试",
    });
  });
});

describe("getPullState", () => {
  it("reads public PR state without a token", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ state: "closed", merged: true, mergeable: null }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(getPullState(42)).resolves.toEqual({ state: "closed", merged: true, mergeable: null });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it("maps 404 to null", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("no", { status: 404 })));
    await expect(getPullState(999)).resolves.toBeNull();
  });

  it("wraps network failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        throw new Error("offline");
      }),
    );
    await expect(getPullState(42)).rejects.toBeInstanceOf(GitHubDirectError);
  });
});

describe("ContributionSubmitError surface", () => {
  it("is thrown for missing upstream records", async () => {
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.includes(`/contents/data/events/${EVENT_ID}.json`),
        handle: () => new Response("not found", { status: 404 }),
      },
    ]);
    vi.stubGlobal("fetch", upstream);
    await expect(submitSignedContribution(SUBMIT_ARGS)).rejects.toBeInstanceOf(ContributionSubmitError);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionSubmit.test.ts`
Expected: FAIL（`../lib/contribution/prTemplate` 等模块不存在）。

- [ ] **Step 3: 实现 prTemplate.ts**

`apps/web/src/lib/contribution/prTemplate.ts`：

```ts
import {
  CORRECTION_PATHS,
  sameJson,
  type EventRecord,
} from "@nexttimeplayer/shared";

export type ContributionScenario = "correction" | "video";

export interface CorrectionChangeLine {
  path: string;
  before: string | null;
  after: string | null;
}

export interface PrTemplateInput {
  scenario: ContributionScenario;
  changes: CorrectionChangeLine[];
  link: { label: string; url: string } | null;
  statement: string;
  evidenceUrl: string | null;
  channel: "github" | "bot";
  githubLogin: string | null;
  attribution: string | null;
}

const LOCATION_KEYS = ["city", "region", "venue", "address"] as const;

export function contributionPrTitle(scenario: ContributionScenario, eventTitle: string): string {
  return `${scenario === "video" ? "视频补充" : "资料修正"}：${eventTitle}`;
}

export function correctionChangeLines(before: EventRecord, after: EventRecord): CorrectionChangeLine[] {
  const lines: CorrectionChangeLine[] = [];
  if (before.data.title !== after.data.title) {
    lines.push({ path: CORRECTION_PATHS.title, before: before.data.title, after: after.data.title });
  }
  if (!sameJson(before.data.time.date, after.data.time.date)) {
    lines.push({ path: CORRECTION_PATHS.date, before: before.data.time.date, after: after.data.time.date });
  }
  for (const key of LOCATION_KEYS) {
    if (!sameJson(before.data.location[key], after.data.location[key])) {
      lines.push({ path: CORRECTION_PATHS[key], before: before.data.location[key], after: after.data.location[key] });
    }
  }
  return lines;
}

function display(value: string | null): string {
  return value === null || value === "" ? "（空）" : value;
}

export function contributionPrBody(input: PrTemplateInput): string {
  const lines: string[] = ["## 修改内容"];
  if (input.scenario === "video" && input.link !== null) {
    lines.push(`- 新增视频链接：[${input.link.label}](${input.link.url})`);
  } else {
    for (const change of input.changes) {
      lines.push(`- \`${change.path}\`: ${display(change.before)} → ${display(change.after)}`);
    }
  }
  lines.push("", "## 来源与权利依据", input.statement.trim());
  if (input.evidenceUrl !== null && input.evidenceUrl !== "") {
    lines.push("", `佐证链接：${input.evidenceUrl}`);
  }
  lines.push(
    "",
    "## 验证方式",
    "在 NextTimePlayer 演出详情页提交；字段白名单与统一 diff 已通过前端校验，本 PR 将由 CI 再次校验。",
    "",
    "## 贡献者声明",
  );
  if (input.channel === "bot") {
    const name = input.attribution !== null && input.attribution.trim() !== "" ? input.attribution.trim() : "匿名";
    lines.push(`贡献者：${name}（未验证）`);
  } else {
    lines.push(`贡献者：@${input.githubLogin ?? "unknown"}（GitHub 账户提交）`);
  }
  return lines.join("\n");
}
```

- [ ] **Step 4: 实现 githubDirect.ts**

`apps/web/src/lib/contribution/githubDirect.ts`：

```ts
import { base64ToBytes, eventRecordSchema, type EventRecord } from "@nexttimeplayer/shared";

const GITHUB_API = "https://api.github.com";
const UPSTREAM = "solar-42/fddm";
const TIMEOUT_MS = 15_000;
const FORK_POLL_INTERVAL_MS = 2_000;
const FORK_MAX_WAIT_MS = 30_000;

export class GitHubDirectError extends Error {
  constructor(
    public readonly code: "http" | "invalid_payload" | "fork_timeout" | "fork_conflict" | "pr_conflict",
    message: string,
  ) {
    super(message);
    this.name = "GitHubDirectError";
  }
}

async function ghFetch(token: string | null, url: string, init: RequestInit = {}): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "NextTimePlayer",
    ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    ...((init.headers as Record<string, string> | undefined) ?? {}),
  };
  try {
    return await fetch(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GitHubDirectError("http", "无法连接 GitHub");
  }
}

export interface UpstreamEventFile {
  sha: string;
  record: EventRecord;
}

export async function getUpstreamEventFile(token: string, eventId: string): Promise<UpstreamEventFile | null> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${UPSTREAM}/contents/data/events/${eventId}.json?ref=main`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GitHubDirectError("http", `读取记录失败（HTTP ${res.status}）`);
  const body = (await res.json()) as { sha?: unknown; content?: unknown };
  if (typeof body.sha !== "string" || typeof body.content !== "string") {
    throw new GitHubDirectError("invalid_payload", "记录响应格式无效");
  }
  const text = new TextDecoder().decode(base64ToBytes(body.content.replace(/\s+/g, "")));
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new GitHubDirectError("invalid_payload", "记录 JSON 无效");
  }
  const record = eventRecordSchema.safeParse(parsed);
  if (!record.success) throw new GitHubDirectError("invalid_payload", "记录未通过 schema 校验");
  return { sha: body.sha, record: record.data };
}

async function forkExists(token: string, login: string): Promise<boolean> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${login}/fddm`);
  if (res.status === 404) return false;
  if (!res.ok) throw new GitHubDirectError("http", `fork 查询失败（HTTP ${res.status}）`);
  return true;
}

export interface ForkPollOptions {
  sleep?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
  maxWaitMs?: number;
}

export async function ensureFork(token: string, login: string, options: ForkPollOptions = {}): Promise<void> {
  if (await forkExists(token, login)) return;
  const created = await ghFetch(token, `${GITHUB_API}/repos/${UPSTREAM}/forks`, { method: "POST" });
  if (created.status !== 202 && created.status !== 200) {
    throw new GitHubDirectError("http", `fork 创建失败（HTTP ${created.status}）`);
  }
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const pollIntervalMs = options.pollIntervalMs ?? FORK_POLL_INTERVAL_MS;
  const maxWaitMs = options.maxWaitMs ?? FORK_MAX_WAIT_MS;
  let waited = 0;
  while (waited < maxWaitMs) {
    await sleep(pollIntervalMs);
    waited += pollIntervalMs;
    if (await forkExists(token, login)) return;
  }
  throw new GitHubDirectError("fork_timeout", "等待 fork 创建超时（30 秒），请稍后重试");
}

export async function syncFork(token: string, login: string): Promise<void> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${login}/fddm/merge-upstream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ branch: "main" }),
  });
  if (res.status === 409) throw new GitHubDirectError("fork_conflict", "fork 与上游存在冲突，无法同步");
  if (!res.ok) throw new GitHubDirectError("http", `fork 同步失败（HTTP ${res.status}）`);
}

export async function getForkFileSha(token: string, login: string, path: string): Promise<string | null> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${login}/fddm/contents/${path}?ref=main`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GitHubDirectError("http", `fork 文件查询失败（HTTP ${res.status}）`);
  const body = (await res.json()) as { sha?: unknown };
  if (typeof body.sha !== "string") throw new GitHubDirectError("invalid_payload", "fork 文件响应格式无效");
  return body.sha;
}

export async function createForkBranch(token: string, login: string, branch: string, fromSha: string): Promise<void> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${login}/fddm/git/refs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: fromSha }),
  });
  if (res.status !== 201) throw new GitHubDirectError("http", `创建分支失败（HTTP ${res.status}）`);
}

export interface PutForkFileInput {
  path: string;
  contentBase64: string;
  message: string;
  branch: string;
  sha?: string;
}

export async function putForkFile(token: string, login: string, input: PutForkFileInput): Promise<void> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${login}/fddm/contents/${input.path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: input.message,
      content: input.contentBase64,
      branch: input.branch,
      ...(input.sha === undefined ? {} : { sha: input.sha }),
    }),
  });
  if (res.status !== 200 && res.status !== 201) {
    throw new GitHubDirectError("http", `写入 ${input.path} 失败（HTTP ${res.status}）`);
  }
}

export interface PullCreateInput {
  title: string;
  head: string;
  base: string;
  body: string;
}

export async function createPullViaProxy(
  token: string,
  input: PullCreateInput,
): Promise<{ number: number; htmlUrl: string }> {
  let res: Response;
  try {
    res = await fetch("/api/gh/pulls", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new GitHubDirectError("http", "无法连接 PR 代理");
  }
  if (res.status === 409) throw new GitHubDirectError("pr_conflict", "资料已更新，请刷新当前记录后重新编辑");
  if (!res.ok) throw new GitHubDirectError("http", `创建 PR 失败（HTTP ${res.status}）`);
  const body = (await res.json()) as { number?: unknown; html_url?: unknown };
  if (typeof body.number !== "number" || typeof body.html_url !== "string") {
    throw new GitHubDirectError("invalid_payload", "创建 PR 响应格式无效");
  }
  return { number: body.number, htmlUrl: body.html_url };
}

export interface PullState {
  state: "open" | "closed";
  merged: boolean;
  mergeable: boolean | null;
}

export async function getPullState(prNumber: number): Promise<PullState | null> {
  const res = await ghFetch(null, `${GITHUB_API}/repos/${UPSTREAM}/pulls/${prNumber}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GitHubDirectError("http", `PR 状态查询失败（HTTP ${res.status}）`);
  const body = (await res.json()) as { state?: unknown; merged?: unknown; mergeable?: unknown };
  if (body.state !== "open" && body.state !== "closed") {
    throw new GitHubDirectError("invalid_payload", "PR 状态响应格式无效");
  }
  return {
    state: body.state,
    merged: body.merged === true,
    mergeable: typeof body.mergeable === "boolean" ? body.mergeable : null,
  };
}
```

- [ ] **Step 5: 实现 submitGithub.ts**

`apps/web/src/lib/contribution/submitGithub.ts`：

```ts
import { bytesToBase64, prettyRecordJson, type ContributionPlan } from "@nexttimeplayer/shared";
import {
  GitHubDirectError,
  createForkBranch,
  createPullViaProxy,
  ensureFork,
  getForkFileSha,
  getPullState,
  getUpstreamEventFile,
  putForkFile,
  syncFork,
} from "./githubDirect";

export class ContributionSubmitError extends Error {
  constructor(
    public readonly code:
      | "baseline_changed"
      | "record_missing"
      | "fork_conflict"
      | "fork_timeout"
      | "merge_conflict"
      | "network",
    message: string,
  ) {
    super(message);
    this.name = "ContributionSubmitError";
  }
}

export interface SubmitSignedInput {
  token: string;
  login: string;
  plan: ContributionPlan;
  baselineSha: string;
  title: string;
  body: string;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface SubmitSignedResult {
  prNumber: number;
  prUrl: string;
  branch: string;
}

function mapError(error: unknown): ContributionSubmitError {
  if (error instanceof ContributionSubmitError) return error;
  if (error instanceof GitHubDirectError) {
    switch (error.code) {
      case "fork_timeout":
        return new ContributionSubmitError("fork_timeout", error.message);
      case "fork_conflict":
        return new ContributionSubmitError("fork_conflict", "fork 与上游存在冲突，请稍后重试");
      case "pr_conflict":
        return new ContributionSubmitError("baseline_changed", "资料已更新，请刷新当前记录后重新编辑");
      default:
        return new ContributionSubmitError("network", error.message);
    }
  }
  return new ContributionSubmitError("network", error instanceof Error ? error.message : "提交时发生未知错误");
}

export async function submitSignedContribution(input: SubmitSignedInput): Promise<SubmitSignedResult> {
  const now = input.now ?? Date.now;
  const eventPath = `data/events/${input.plan.eventRecord.id}.json`;
  const sourcePath = `data/sources/${input.plan.sourceRecord.id}.json`;
  try {
    // ① 基线校验：上游必须仍是用户预览时的版本
    const baseline = await getUpstreamEventFile(input.token, input.plan.eventRecord.id);
    if (baseline === null) {
      throw new ContributionSubmitError("record_missing", "在线记录不存在，可能已被移除");
    }
    if (baseline.sha !== input.baselineSha) {
      throw new ContributionSubmitError("baseline_changed", "资料已更新，请刷新当前记录后重新编辑");
    }
    // ② fork 就绪（不存在则创建并轮询 ≤30s）
    await ensureFork(input.token, input.login, { sleep: input.sleep });
    // ③ 同步 fork 至最新上游
    await syncFork(input.token, input.login);
    // ④ fork 的 main 必须与基线一致；不一致重试一次
    let forkSha = await getForkFileSha(input.token, input.login, eventPath);
    if (forkSha !== input.baselineSha) {
      await syncFork(input.token, input.login);
      forkSha = await getForkFileSha(input.token, input.login, eventPath);
    }
    if (forkSha !== input.baselineSha) {
      throw new ContributionSubmitError("fork_conflict", "fork 同步未完成，请稍后重试");
    }
    // ⑤–⑥ 建分支 + 双文件提交（source 新增、event 更新）
    const branch = `contribute/evt-${input.plan.eventRecord.id.slice(0, 8)}-${now()}`;
    const label = input.plan.scenario === "video" ? "视频补充" : "资料修正";
    const message = `${label}: ${input.plan.eventRecord.data.title} (r${input.plan.eventRecord.revision - 1}→r${input.plan.eventRecord.revision})`;
    await createForkBranch(input.token, input.login, branch, forkSha);
    await putForkFile(input.token, input.login, {
      path: sourcePath,
      contentBase64: bytesToBase64(new TextEncoder().encode(prettyRecordJson(input.plan.sourceRecord))),
      message,
      branch,
    });
    await putForkFile(input.token, input.login, {
      path: eventPath,
      contentBase64: bytesToBase64(new TextEncoder().encode(prettyRecordJson(input.plan.eventRecord))),
      message,
      branch,
      sha: forkSha,
    });
    // ⑦ 建 PR（经 Worker 代理，head 带用户名前缀）
    const pr = await createPullViaProxy(input.token, {
      title: input.title,
      head: `${input.login}:${branch}`,
      base: "main",
      body: input.body,
    });
    // ⑧ mergeable 检查（null = GitHub 尚未计算完毕，不阻塞）
    const state = await getPullState(pr.number);
    if (state !== null && state.mergeable === false) {
      throw new ContributionSubmitError("merge_conflict", "与最新资料存在冲突，请刷新后重试");
    }
    return { prNumber: pr.number, prUrl: pr.htmlUrl, branch };
  } catch (error) {
    throw mapError(error);
  }
}
```

实现要点（不得偏离）：
- 步骤顺序与 §8.4 一致；所有等待时长（fork 轮询）必须通过 `sleep` 注入，测试零真实等待。
- `getPullState` 为公开数据查询（公开仓库），不带 token，避免多余鉴权面。
- PR 创建的 409 与 mergeable=false 都映射为用户可执行的刷新提示；错误不外泄 GitHub 原始报文。

- [ ] **Step 6: 运行测试与 typecheck**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionSubmit.test.ts`
Expected: PASS（14 个用例全绿）。

Run: `pnpm --filter web typecheck`
Expected: EXIT 0。

- [ ] **Step 7: 提交**

```bash
git add apps/web/src/lib/contribution/prTemplate.ts apps/web/src/lib/contribution/githubDirect.ts apps/web/src/lib/contribution/submitGithub.ts apps/web/src/__tests__/contributionSubmit.test.ts
git commit -m "feat: 新增署名路径八步 PR 提交与四段模板"
```

---

### Task 6: Turnstile 组件 + 无账号代提交客户端

**Files:**
- Create: `apps/web/src/lib/contribution/turnstile.ts`
- Create: `apps/web/src/components/TurnstileWidget.tsx`
- Create: `apps/web/src/lib/contribution/submitBot.ts`
- Test: `apps/web/src/__tests__/turnstileWidget.test.tsx`
- Test: `apps/web/src/__tests__/contributionBot.test.ts`

**Interfaces:**
- Consumes: T3 端点 `POST /api/gh/contribute`；T1 `ContributionPlan`。
- Produces（T7 使用）:
  - `turnstileSiteKey(): string | null`（读 `VITE_TURNSTILE_SITE_KEY`，未配置 → 组件不渲染、token 传空串，R4）；`loadTurnstileScript(): Promise<void>`（explicit 渲染模式，单例 loader）。
  - `<TurnstileWidget onToken={(token) => …} />`（回调 token；过期/错误回调传空串；卸载时 `turnstile.remove`）。
  - `submitBotContribution({plan, title, body, turnstileToken, statement}): Promise<{prUrl, prNumber, branch}>`；失败抛 `ContributionBotError { code, status }`，中文文案映射内置。
- 备注：仓库当前无 CSP（推迟到 M6）；M6 引入 CSP 时必须放行 `challenges.cloudflare.com`（`script-src` / `frame-src` / `connect-src`，§8.8）。

- [ ] **Step 1: 写失败测试**

`apps/web/src/__tests__/turnstileWidget.test.tsx`：

```tsx
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { TurnstileWidget } from "../components/TurnstileWidget";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete window.turnstile;
});

describe("TurnstileWidget", () => {
  it("renders nothing when no site key is configured", () => {
    const { container } = render(<TurnstileWidget onToken={() => {}} />);
    expect(container.querySelector("[data-testid='turnstile-widget']")).toBeNull();
  });

  it("renders the widget and forwards the token callback", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site-key-1");
    const onToken = vi.fn();
    const renderWidget = vi.fn((_element: HTMLElement, options: { callback: (token: string) => void }) => {
      options.callback("turnstile-token");
      return "widget-1";
    });
    window.turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() };
    const { container } = render(<TurnstileWidget onToken={onToken} />);
    await waitFor(() => {
      expect(renderWidget).toHaveBeenCalledTimes(1);
    });
    expect(container.querySelector("[data-testid='turnstile-widget']")).not.toBeNull();
    expect(onToken).toHaveBeenCalledWith("turnstile-token");
  });

  it("removes the widget on unmount", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site-key-1");
    const remove = vi.fn();
    window.turnstile = {
      render: vi.fn(() => "widget-9"),
      reset: vi.fn(),
      remove,
    };
    const { unmount } = render(<TurnstileWidget onToken={() => {}} />);
    await waitFor(() => {
      expect(window.turnstile?.render).toHaveBeenCalled();
    });
    unmount();
    expect(remove).toHaveBeenCalledWith("widget-9");
  });
});
```

`apps/web/src/__tests__/contributionBot.test.ts`：

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContributionBotError, submitBotContribution } from "../lib/contribution/submitBot";

afterEach(() => {
  vi.unstubAllGlobals();
});

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE_ID = "22222222-2222-4222-8222-222222222222";
const NOW_TEXT = "2026-12-11T00:00:00Z";

const PLAN = {
  scenario: "correction" as const,
  eventRecord: {
    schemaVersion: 2,
    id: EVENT_ID,
    kind: "event" as const,
    revision: 6,
    updatedAt: NOW_TEXT,
    sources: [{ sourceId: SOURCE_ID, locator: "来源：截图", fields: ["/data/location/city"] }],
    data: {
      title: "长春站巡演",
      artistIds: ["44444444-4444-4444-8444-444444444444"],
      performanceType: "livehouse",
      originalType: "original",
      status: "confirmed",
      time: { date: "2026-03-01", startsAt: "19:30", timeZone: "Asia/Shanghai" },
      location: { mode: "physical", city: "上海", region: "吉林", venue: "示例场馆", address: null },
      setlistStatus: "draft",
      setlist: [],
      links: [],
    },
  },
  sourceRecord: {
    schemaVersion: 1,
    id: SOURCE_ID,
    kind: "source" as const,
    revision: 1 as const,
    updatedAt: NOW_TEXT,
    sources: [],
    data: {
      title: "用户提交修正",
      sourceType: "community" as const,
      url: null,
      retrievedAt: NOW_TEXT,
      contentAsOf: null,
      licenseNotice: null,
      artifactSha256: null,
    },
  },
  changedFields: ["/data/location/city"],
};

const INPUT = {
  plan: PLAN,
  title: "资料修正：长春站巡演",
  body: "四段正文",
  turnstileToken: "ts-token",
  statement: "巡演群公告截图",
};

describe("submitBotContribution", () => {
  it("posts both records to the worker and returns the PR", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json({ prUrl: "https://github.com/solar-42/fddm/pull/7", prNumber: 7, branch: "bot/contribute/x-1" }, { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(submitBotContribution(INPUT)).resolves.toEqual({
      prUrl: "https://github.com/solar-42/fddm/pull/7",
      prNumber: 7,
      branch: "bot/contribute/x-1",
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/gh/contribute");
    const sent = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>;
    expect(sent.record).toMatchObject({ id: EVENT_ID, revision: 6 });
    expect(sent.sourceRecord).toMatchObject({ id: SOURCE_ID, revision: 1 });
    expect(sent.title).toBe("资料修正：长春站巡演");
    expect(sent.turnstileToken).toBe("ts-token");
    expect(sent.statement).toBe("巡演群公告截图");
  });

  it("maps rate limiting and turnstile failures to friendly messages", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ error: "rate_limited" }, { status: 429 })));
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      code: "rate_limited",
      status: 429,
      message: "提交过于频繁，请稍后再试",
    });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ error: "turnstile_failed" }, { status: 403 })));
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      code: "turnstile_failed",
      message: "人机校验未通过，请重试",
    });
  });

  it("surfaces the validation code from invalid_contribution responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "invalid_contribution", code: "revision_not_bumped" }, { status: 422 }),
      ),
    );
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      code: "revision_not_bumped",
      status: 422,
      message: "提交未通过校验（revision_not_bumped）",
    });
  });

  it("explains disabled bot submissions", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ error: "bot_not_configured" }, { status: 503 })));
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      code: "bot_not_configured",
      message: "本站未启用无账号提交，请使用 GitHub 通道",
    });
  });

  it("wraps network failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () => {
        throw new Error("offline");
      }),
    );
    await expect(submitBotContribution(INPUT)).rejects.toBeInstanceOf(ContributionBotError);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/turnstileWidget.test.tsx src/__tests__/contributionBot.test.ts`
Expected: FAIL（组件与模块不存在）。

- [ ] **Step 3: 实现 turnstile.ts**

`apps/web/src/lib/contribution/turnstile.ts`：

```ts
export interface TurnstileRenderOptions {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
  theme?: "auto" | "light" | "dark";
}

export interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId?: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export function turnstileSiteKey(): string | null {
  const value: unknown = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  return typeof value === "string" && value !== "" ? value : null;
}

let loader: Promise<void> | null = null;

export function loadTurnstileScript(): Promise<void> {
  if (window.turnstile !== undefined) return Promise.resolve();
  if (loader !== null) return loader;
  loader = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loader = null;
      reject(new Error("Turnstile 脚本加载失败"));
    };
    document.head.appendChild(script);
  });
  return loader;
}
```

- [ ] **Step 4: 实现 TurnstileWidget.tsx**

`apps/web/src/components/TurnstileWidget.tsx`：

```tsx
import { useEffect, useRef } from "react";
import { loadTurnstileScript, turnstileSiteKey } from "../lib/contribution/turnstile";

interface TurnstileWidgetProps {
  onToken: (token: string) => void;
}

export function TurnstileWidget({ onToken }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const siteKey = turnstileSiteKey();

  useEffect(() => {
    if (siteKey === null) return;
    let disposed = false;
    let widgetId: string | null = null;
    void loadTurnstileScript()
      .then(() => {
        if (disposed || containerRef.current === null || window.turnstile === undefined) return;
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(""),
          "error-callback": () => onTokenRef.current(""),
        });
      })
      .catch(() => {
        onTokenRef.current("");
      });
    return () => {
      disposed = true;
      if (widgetId !== null && window.turnstile !== undefined) window.turnstile.remove(widgetId);
    };
  }, [siteKey]);

  if (siteKey === null) return null;
  return <div ref={containerRef} data-testid="turnstile-widget" />;
}
```

- [ ] **Step 5: 实现 submitBot.ts**

`apps/web/src/lib/contribution/submitBot.ts`：

```ts
import { z } from "zod";
import type { ContributionPlan } from "@nexttimeplayer/shared";

const TIMEOUT_MS = 30_000;

export class ContributionBotError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ContributionBotError";
  }
}

export interface SubmitBotInput {
  plan: ContributionPlan;
  title: string;
  body: string;
  turnstileToken: string;
  statement: string;
}

const successSchema = z.object({
  prUrl: z.string().min(1),
  prNumber: z.number().int(),
  branch: z.string().min(1),
});

const failureSchema = z.object({
  error: z.string().optional(),
  code: z.string().optional(),
});

const BOT_MESSAGES: Record<string, string> = {
  rate_limited: "提交过于频繁，请稍后再试",
  turnstile_failed: "人机校验未通过，请重试",
  record_not_found: "在线记录不存在，可能已被移除",
  source_exists: "提交编号冲突，请重试",
  invalid_title_prefix: "提交标题无效",
  title_prefix_mismatch: "提交类型与内容不一致",
  invalid_body: "提交内容无效",
  github_unreachable: "GitHub 暂不可用，请稍后再试",
  github_rejected: "GitHub 拒绝了本次提交，请稍后再试",
  upstream_invalid_record: "上游记录无法解析，请稍后再试",
  bot_not_configured: "本站未启用无账号提交，请使用 GitHub 通道",
};

export async function submitBotContribution(
  input: SubmitBotInput,
): Promise<{ prUrl: string; prNumber: number; branch: string }> {
  let res: Response;
  try {
    res = await fetch("/api/gh/contribute", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        record: input.plan.eventRecord,
        sourceRecord: input.plan.sourceRecord,
        title: input.title,
        body: input.body,
        turnstileToken: input.turnstileToken,
        statement: input.statement,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ContributionBotError("network", 0, "网络异常，请稍后再试");
  }
  if (res.status === 201) {
    const parsed = successSchema.safeParse(await res.json());
    if (!parsed.success) throw new ContributionBotError("invalid_response", res.status, "提交响应格式无效");
    return parsed.data;
  }
  let failure: { error?: string; code?: string } = {};
  try {
    failure = failureSchema.parse(await res.json());
  } catch {
    failure = {};
  }
  if (failure.error === "invalid_contribution" && failure.code !== undefined) {
    throw new ContributionBotError(failure.code, res.status, `提交未通过校验（${failure.code}）`);
  }
  const code = failure.error ?? "unknown";
  throw new ContributionBotError(code, res.status, BOT_MESSAGES[code] ?? "提交失败，请稍后再试");
}
```

- [ ] **Step 6: 运行测试与 typecheck**

Run: `pnpm --filter web exec vitest run src/__tests__/turnstileWidget.test.tsx src/__tests__/contributionBot.test.ts`
Expected: PASS（3 + 5 个用例全绿）。

Run: `pnpm --filter web typecheck`
Expected: EXIT 0（`Window.turnstile` 全局扩型生效）。

- [ ] **Step 7: 提交**

```bash
git add apps/web/src/lib/contribution/turnstile.ts apps/web/src/components/TurnstileWidget.tsx apps/web/src/lib/contribution/submitBot.ts apps/web/src/__tests__/turnstileWidget.test.tsx apps/web/src/__tests__/contributionBot.test.ts
git commit -m "feat: 新增 Turnstile 组件与无账号代提交客户端"
```

---

### Task 7: 详情页贡献面板 + 本地贡献记录

**Files:**
- Modify: `apps/web/src/lib/db.ts`（`ContributionRow` 增补 `channel` / `title` / `targetRevision`；无索引变化，无需升 Dexie version）
- Create: `apps/web/src/lib/contribution/diff.ts`
- Create: `apps/web/src/lib/contribution/store.ts`
- Create: `apps/web/src/components/DiffView.tsx`
- Create: `apps/web/src/components/ContributionPanel.tsx`
- Modify: `apps/web/src/routes/EventDetailPage.tsx`（`</section>`（现场视频段，第 60 行）后挂载面板）
- Modify: `apps/web/src/components/LinkList.tsx`（空态文案改为「暂无关联视频，欢迎通过下方贡献面板补充。」）
- Test: `apps/web/src/__tests__/contributionDiff.test.ts`
- Test: `apps/web/src/__tests__/contributionStore.test.ts`
- Test: `apps/web/src/__tests__/contributionPanel.test.tsx`

**Interfaces:**
- Consumes: T1 `buildContribution` / `ContributionBuildError` / `generateSourceId` / `CorrectionChanges`；T4 `tokenStorage` / `githubAuth.fetchViewerLogin`；T5 `getUpstreamEventFile` / `GitHubDirectError` / `contributionPrTitle` / `contributionPrBody` / `correctionChangeLines` / `submitSignedContribution`；T6 `submitBotContribution` / `TurnstileWidget` / `turnstileSiteKey`。
- Produces（T8 使用）:
  - `store.ts`：`recordContribution(row: NewContribution): Promise<number>`、`listContributions(): Promise<ContributionRow[]>`（按 createdAt 倒序、id 倒序破平）、`findOpenContribution(recordId): Promise<ContributionRow | null>`（含 `pr_open` 与 `merged`）、`refreshContributionStatuses(rows): Promise<{rows, failed}>`（`getPullState`，merged→`merged`、closed→`closed`，失败计入 failed 不抛）、`markPublishedContributions(revisions: Map<string, number>): Promise<number>`（`merged` 且 `revision >= targetRevision` → `published`）。状态集合：`pr_open | merged | published | closed`。
  - `diff.ts`：`diffLines(before: string | null, after: string | null): DiffLine[]`（行级 LCS；字段值为短文本时即单行替换展示，不生成 `@@` hunk 头，足够 UI 预览用途）、`fieldLabel(path): string`。
  - `DiffView`：`<DiffView scenario changes link />`，diff 行渲染为单文本节点 `"+ 上海"`（测试可精确断言）。
- 面板行为：双 Tab（资料纠错 / 补充视频）；字段预填自本地记录；「预览变更」用 T1 构造 plan（`channel` = `tokenStorage.read()` 有 token → `github`，否则 `bot`；github 通道先 `getUpstreamEventFile` 取基线 sha 并以在线记录重建）；预览后显示 diff、通道说明、确认勾选、「提交贡献」；bot 通道显示 Turnstile + 署名输入；离线时展示「需要联网完成贡献」并禁用按钮；同记录存在进行中贡献时行内二次确认；成功后写入本地 `contributions` 并展示 PR 链接与「前往『我的贡献』」深链。

- [ ] **Step 1: 写失败测试**

`apps/web/src/__tests__/contributionDiff.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { diffLines, fieldLabel } from "../lib/contribution/diff";

describe("diffLines", () => {
  it("returns same lines for equal values", () => {
    expect(diffLines("a\nb", "a\nb").map((line) => line.type)).toEqual(["same", "same"]);
  });

  it("marks removed and added lines around the change", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc")).toEqual([
      { type: "same", text: "a" },
      { type: "removed", text: "b" },
      { type: "added", text: "x" },
      { type: "same", text: "c" },
    ]);
  });

  it("handles null as empty text", () => {
    expect(diffLines(null, "新值")).toEqual([{ type: "added", text: "新值" }]);
    expect(diffLines("旧值", null)).toEqual([{ type: "removed", text: "旧值" }]);
  });
});

describe("fieldLabel", () => {
  it("maps known paths and passes through unknown ones", () => {
    expect(fieldLabel("/data/location/city")).toBe("城市");
    expect(fieldLabel("/custom")).toBe("/custom");
  });
});
```

`apps/web/src/__tests__/contributionStore.test.ts`：

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../lib/db";
import {
  findOpenContribution,
  listContributions,
  markPublishedContributions,
  recordContribution,
  refreshContributionStatuses,
} from "../lib/contribution/store";
import { getPullState } from "../lib/contribution/githubDirect";

vi.mock("../lib/contribution/githubDirect", () => ({
  getPullState: vi.fn(),
}));

const RECORD_ID = "11111111-1111-4111-8111-111111111111";

const BASE_ROW = {
  recordId: RECORD_ID,
  branch: "contribute/evt-1",
  prUrl: "https://github.com/solar-42/fddm/pull/4",
  prNumber: 4,
  channel: "bot" as const,
  title: "资料修正：长春站巡演",
  targetRevision: 6,
};

beforeEach(async () => {
  await db.contributions.clear();
  vi.mocked(getPullState).mockReset();
});

describe("contribution store", () => {
  it("records contributions as pr_open and lists newest first", async () => {
    const first = await recordContribution(BASE_ROW);
    const second = await recordContribution({ ...BASE_ROW, prNumber: 5 });
    const rows = await listContributions();
    expect(rows.map((row) => row.status)).toEqual(["pr_open", "pr_open"]);
    expect(rows[0]?.id).toBe(second);
    expect(rows[1]?.id).toBe(first);
  });

  it("finds open or merged contributions and ignores finished ones", async () => {
    await recordContribution(BASE_ROW);
    expect(await findOpenContribution(RECORD_ID)).not.toBeNull();
    await db.contributions.clear();
    await db.contributions.add({ ...BASE_ROW, status: "published", createdAt: 1, updatedAt: 1 });
    expect(await findOpenContribution(RECORD_ID)).toBeNull();
  });

  it("refreshes pr_open rows from GitHub state", async () => {
    const mergedId = await recordContribution(BASE_ROW);
    const closedId = await recordContribution({ ...BASE_ROW, prNumber: 8 });
    const rows = await listContributions();
    vi.mocked(getPullState).mockImplementation(async (prNumber) => {
      if (prNumber === 4) return { state: "closed", merged: true, mergeable: null };
      if (prNumber === 8) return { state: "closed", merged: false, mergeable: null };
      return { state: "open", merged: false, mergeable: true };
    });
    const result = await refreshContributionStatuses(rows);
    expect(result.failed).toBe(0);
    const stored = await db.contributions.toArray();
    expect(stored.find((row) => row.id === mergedId)?.status).toBe("merged");
    expect(stored.find((row) => row.id === closedId)?.status).toBe("closed");
  });

  it("counts refresh failures without throwing", async () => {
    await recordContribution(BASE_ROW);
    const rows = await listContributions();
    vi.mocked(getPullState).mockRejectedValue(new Error("offline"));
    const result = await refreshContributionStatuses(rows);
    expect(result.failed).toBe(1);
    expect((await db.contributions.toArray())[0]?.status).toBe("pr_open");
  });

  it("marks merged contributions published once the revision lands", async () => {
    await db.contributions.add({ ...BASE_ROW, status: "merged", createdAt: 1, updatedAt: 1 });
    expect(await markPublishedContributions(new Map([[RECORD_ID, 5]]))).toBe(0);
    expect(await markPublishedContributions(new Map([[RECORD_ID, 6]]))).toBe(1);
    expect((await db.contributions.toArray())[0]?.status).toBe("published");
  });
});
```

`apps/web/src/__tests__/contributionPanel.test.tsx`：

```tsx
import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContributionPanel } from "../components/ContributionPanel";
import { db } from "../lib/db";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

const EVENT: EventRecord = {
  schemaVersion: 1,
  id: EVENT_ID,
  kind: "event",
  revision: 5,
  updatedAt: "2026-11-30T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "EP巡演",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: null },
    setlistStatus: "partial",
    setlist: [],
    links: [],
  },
};

beforeEach(async () => {
  await db.contributions.clear();
  sessionStorage.clear();
  localStorage.clear();
});

function renderPanel() {
  return render(
    <MemoryRouter>
      <ContributionPanel event={EVENT} />
    </MemoryRouter>,
  );
}

describe("ContributionPanel", () => {
  it("prefills fields and disables submission when offline", () => {
    const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderPanel();
    expect(screen.getByLabelText("演出标题")).toHaveValue("长春站巡演");
    expect(screen.getByText("需要联网完成贡献")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "预览变更" })).toBeDisabled();
    spy.mockRestore();
  });

  it("previews a correction and submits it through the bot channel", async () => {
    const user = userEvent.setup();
    renderPanel();
    const city = screen.getByLabelText("城市");
    await user.clear(city);
    await user.type(city, "上海");
    await user.type(screen.getByLabelText("修改说明"), "巡演群公告截图与现场海报");
    await user.click(screen.getByRole("button", { name: "预览变更" }));

    const diff = await screen.findByTestId("contribution-diff");
    expect(within(diff).getByText("+ 上海")).toBeInTheDocument();
    expect(screen.getByText(/无账号代提交/)).toBeInTheDocument();

    await user.click(screen.getByLabelText("我已确认以上内容真实准确"));
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json(
        { prUrl: "https://github.com/solar-42/fddm/pull/9", prNumber: 9, branch: "bot/contribute/x" },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await user.click(screen.getByRole("button", { name: "提交贡献" }));
    expect(await screen.findByText(/提交成功/)).toBeInTheDocument();

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/gh/contribute");
    const sent = JSON.parse(String((init as RequestInit).body)) as {
      record: { revision: number; data: { location: { city: string | null } } };
      turnstileToken: string;
    };
    expect(sent.record.revision).toBe(6);
    expect(sent.record.data.location.city).toBe("上海");
    expect(sent.turnstileToken).toBe("");
    const rows = await db.contributions.toArray();
    expect(rows[0]).toMatchObject({
      recordId: EVENT_ID,
      channel: "bot",
      status: "pr_open",
      targetRevision: 6,
      prNumber: 9,
    });
  });

  it("surfaces build errors before any network call", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.type(screen.getByLabelText("修改说明"), "巡演群公告截图与现场海报");
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    expect(await screen.findByText("没有检测到任何修改")).toBeInTheDocument();
  });

  it("asks for confirmation when an open contribution exists", async () => {
    const user = userEvent.setup();
    await db.contributions.add({
      recordId: EVENT_ID,
      branch: "contribute/evt-1",
      prUrl: "https://github.com/solar-42/fddm/pull/7",
      prNumber: 7,
      status: "pr_open",
      channel: "github",
      title: "资料修正：长春站巡演",
      targetRevision: 5,
      createdAt: 1,
      updatedAt: 1,
    });
    renderPanel();
    const city = screen.getByLabelText("城市");
    await user.clear(city);
    await user.type(city, "上海");
    await user.type(screen.getByLabelText("修改说明"), "巡演群公告截图与现场海报");
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await screen.findByTestId("contribution-diff");
    await user.click(screen.getByLabelText("我已确认以上内容真实准确"));
    await user.click(screen.getByRole("button", { name: "提交贡献" }));
    expect(await screen.findByText(/已有进行中的贡献/)).toBeInTheDocument();

    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json(
        { prUrl: "https://github.com/solar-42/fddm/pull/9", prNumber: 9, branch: "bot/contribute/x" },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await user.click(screen.getByRole("button", { name: "仍然提交" }));
    expect(await screen.findByText(/提交成功/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionDiff.test.ts src/__tests__/contributionStore.test.ts src/__tests__/contributionPanel.test.tsx`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 修改 db.ts 的 ContributionRow**

把 `apps/web/src/lib/db.ts` 中 `ContributionRow` 替换为：

```ts
export interface ContributionRow {
  id?: number;
  recordId: string;
  branch: string;
  prUrl: string;
  prNumber: number;
  status: string;
  channel: "github" | "bot";
  title: string;
  targetRevision: number;
  createdAt: number;
  updatedAt: number;
}
```

（新增字段全部不建索引，Dexie 无需升 version。）

- [ ] **Step 4: 实现 diff.ts**

`apps/web/src/lib/contribution/diff.ts`：

```ts
export type DiffLineType = "same" | "removed" | "added";

export interface DiffLine {
  type: DiffLineType;
  text: string;
}

const FIELD_LABELS: Record<string, string> = {
  "/data/title": "标题",
  "/data/time/date": "日期",
  "/data/location/city": "城市",
  "/data/location/region": "地区",
  "/data/location/venue": "场馆",
  "/data/location/address": "地址",
  "/data/links": "视频链接",
};

export function fieldLabel(path: string): string {
  return FIELD_LABELS[path] ?? path;
}

function splitLines(value: string | null): string[] {
  if (value === null || value === "") return [];
  return value.split("\n");
}

function at(table: number[][], i: number, j: number): number {
  return table[i]?.[j] ?? 0;
}

export function diffLines(before: string | null, after: string | null): DiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const row = dp[i];
      if (row === undefined) continue;
      row[j] = a[i] === b[j] ? at(dp, i + 1, j + 1) + 1 : Math.max(at(dp, i + 1, j), at(dp, i, j + 1));
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] ?? "" });
      i += 1;
      j += 1;
    } else if (at(dp, i + 1, j) >= at(dp, i, j + 1)) {
      out.push({ type: "removed", text: a[i] ?? "" });
      i += 1;
    } else {
      out.push({ type: "added", text: b[j] ?? "" });
      j += 1;
    }
  }
  while (i < a.length) {
    out.push({ type: "removed", text: a[i] ?? "" });
    i += 1;
  }
  while (j < b.length) {
    out.push({ type: "added", text: b[j] ?? "" });
    j += 1;
  }
  return out;
}
```

- [ ] **Step 5: 实现 store.ts**

`apps/web/src/lib/contribution/store.ts`：

```ts
import { db, type ContributionRow } from "../db";
import { getPullState } from "./githubDirect";

export type ContributionStatus = "pr_open" | "merged" | "published" | "closed";

export interface NewContribution {
  recordId: string;
  branch: string;
  prUrl: string;
  prNumber: number;
  channel: "github" | "bot";
  title: string;
  targetRevision: number;
}

export async function recordContribution(row: NewContribution): Promise<number> {
  const now = Date.now();
  return db.contributions.add({ ...row, status: "pr_open", createdAt: now, updatedAt: now });
}

export async function listContributions(): Promise<ContributionRow[]> {
  const rows = await db.contributions.toArray();
  return rows.sort((left, right) => right.createdAt - left.createdAt || (right.id ?? 0) - (left.id ?? 0));
}

export async function findOpenContribution(recordId: string): Promise<ContributionRow | null> {
  const rows = await db.contributions.where("recordId").equals(recordId).toArray();
  return rows.find((row) => row.status === "pr_open" || row.status === "merged") ?? null;
}

export interface RefreshResult {
  rows: ContributionRow[];
  failed: number;
}

export async function refreshContributionStatuses(rows: ContributionRow[]): Promise<RefreshResult> {
  let failed = 0;
  const next: ContributionRow[] = [];
  for (const row of rows) {
    if (row.status !== "pr_open" || row.id === undefined) {
      next.push(row);
      continue;
    }
    try {
      const state = await getPullState(row.prNumber);
      const status: ContributionStatus | null = state.merged ? "merged" : state.state === "closed" ? "closed" : null;
      if (status === null) {
        next.push(row);
        continue;
      }
      await db.contributions.update(row.id, { status, updatedAt: Date.now() });
      next.push({ ...row, status });
    } catch {
      failed += 1;
      next.push(row);
    }
  }
  return { rows: next, failed };
}

export async function markPublishedContributions(revisions: Map<string, number>): Promise<number> {
  const rows = await db.contributions.toArray();
  let count = 0;
  for (const row of rows) {
    if (row.status !== "merged" || row.id === undefined) continue;
    const current = revisions.get(row.recordId);
    if (current !== undefined && current >= row.targetRevision) {
      await db.contributions.update(row.id, { status: "published", updatedAt: Date.now() });
      count += 1;
    }
  }
  return count;
}
```

- [ ] **Step 6: 实现 DiffView.tsx**

`apps/web/src/components/DiffView.tsx`：

```tsx
import { diffLines, fieldLabel } from "../lib/contribution/diff";
import type { CorrectionChangeLine } from "../lib/contribution/prTemplate";

interface DiffViewProps {
  scenario: "correction" | "video";
  changes: CorrectionChangeLine[];
  link?: { label: string; url: string } | null;
}

export function DiffView({ scenario, changes, link }: DiffViewProps) {
  if (scenario === "video") {
    if (link === undefined || link === null) return null;
    return (
      <ul className="space-y-2 text-sm">
        <li className="rounded-lg border border-line bg-surface px-3 py-2">
          <span className="mr-2 rounded bg-line px-1.5 py-0.5 text-xs text-ink-2">新增</span>
          {`${link.label} · ${link.url}`}
        </li>
      </ul>
    );
  }
  return (
    <ul className="space-y-2 text-sm">
      {changes.map((change) => (
        <li key={change.path} className="rounded-lg border border-line bg-surface px-3 py-2">
          <p className="mb-1 font-medium">{fieldLabel(change.path)}</p>
          <ul>
            {diffLines(change.before, change.after).map((line, index) => {
              const prefix = line.type === "removed" ? "- " : line.type === "added" ? "+ " : "· ";
              const body = line.text === "" ? "（空）" : line.text;
              return (
                <li
                  key={`${change.path}-${index}`}
                  className={
                    line.type === "removed"
                      ? "text-ink-2 line-through"
                      : line.type === "added"
                        ? "text-accent"
                        : "text-ink-2"
                  }
                >
                  {`${prefix}${body}`}
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 7: 实现 ContributionPanel.tsx**

`apps/web/src/components/ContributionPanel.tsx`：

```tsx
import {
  buildContribution,
  generateSourceId,
  type ContributionPlan,
  type EventRecord,
} from "@nexttimeplayer/shared";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { githubAuth, tokenStorage } from "../lib/contribution/auth";
import { getUpstreamEventFile } from "../lib/contribution/githubDirect";
import {
  contributionPrBody,
  contributionPrTitle,
  correctionChangeLines,
  type CorrectionChangeLine,
} from "../lib/contribution/prTemplate";
import { findOpenContribution, recordContribution } from "../lib/contribution/store";
import { submitBotContribution } from "../lib/contribution/submitBot";
import { submitSignedContribution } from "../lib/contribution/submitGithub";
import { turnstileSiteKey } from "../lib/contribution/turnstile";
import type { ContributionRow } from "../lib/db";
import { DiffView } from "./DiffView";
import { TurnstileWidget } from "./TurnstileWidget";

type Tab = "correction" | "video";

interface PreviewState {
  plan: ContributionPlan;
  before: EventRecord;
  channel: "github" | "bot";
  baselineSha: string | null;
  login: string | null;
  changes: CorrectionChangeLine[];
  link: { label: string; url: string } | null;
}

const INPUT_CLASS = "min-h-11 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";
const PRIMARY_CLASS =
  "min-h-11 rounded-full bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50";

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-ink-2">
        {label}
      </label>
      {children}
    </div>
  );
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);
  return online;
}

export function ContributionPanel({ event }: { event: EventRecord }) {
  const online = useOnline();
  const [tab, setTab] = useState<Tab>("correction");
  const [title, setTitle] = useState(event.data.title);
  const [date, setDate] = useState(event.data.time.date ?? "");
  const [city, setCity] = useState(event.data.location.city ?? "");
  const [region, setRegion] = useState(event.data.location.region ?? "");
  const [venue, setVenue] = useState(event.data.location.venue ?? "");
  const [address, setAddress] = useState(event.data.location.address ?? "");
  const [statement, setStatement] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoLabel, setVideoLabel] = useState("");
  const [attribution, setAttribution] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [duplicate, setDuplicate] = useState<ContributionRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ prUrl: string; prNumber: number } | null>(null);

  function switchTab(next: Tab) {
    setTab(next);
    setPreview(null);
    setConfirmed(false);
    setSuccess(null);
    setError(null);
    setDuplicate(null);
  }

  async function handlePreview() {
    setError(null);
    setSuccess(null);
    setDuplicate(null);
    setConfirmed(false);
    try {
      const token = tokenStorage.read();
      let before = event;
      let baselineSha: string | null = null;
      let login: string | null = null;
      if (token !== null) {
        const upstream = await getUpstreamEventFile(token, event.id);
        if (upstream === null) throw new Error("在线记录不存在，可能已被移除");
        before = upstream.record;
        baselineSha = upstream.sha;
        login = await githubAuth.fetchViewerLogin(token);
      }
      const sourceId = generateSourceId();
      const now = new Date().toISOString();
      let plan: ContributionPlan;
      let link: { label: string; url: string } | null = null;
      if (tab === "correction") {
        plan = buildContribution({
          scenario: "correction",
          before,
          changes: { title, date, city, region, venue, address },
          statement,
          evidenceUrl: evidenceUrl.trim() === "" ? null : evidenceUrl.trim(),
          sourceId,
          now,
        });
      } else {
        link = { label: videoLabel, url: videoUrl };
        plan = buildContribution({ scenario: "video", before, link, statement, sourceId, now });
      }
      const changes = plan.scenario === "correction" ? correctionChangeLines(before, plan.eventRecord) : [];
      setPreview({
        plan,
        before,
        channel: token === null ? "bot" : "github",
        baselineSha,
        login,
        changes,
        link,
      });
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "预览生成失败");
    }
  }

  async function handleSubmit(skipDuplicateCheck = false) {
    if (preview === null) return;
    setError(null);
    if (!skipDuplicateCheck) {
      const open = await findOpenContribution(event.id);
      if (open !== null) {
        setDuplicate(open);
        return;
      }
    }
    setDuplicate(null);
    setBusy(true);
    try {
      const titleText = contributionPrTitle(preview.plan.scenario, preview.before.data.title);
      const body = contributionPrBody({
        scenario: preview.plan.scenario,
        changes: preview.changes,
        link: preview.link,
        statement,
        evidenceUrl: evidenceUrl.trim() === "" ? null : evidenceUrl.trim(),
        channel: preview.channel,
        githubLogin: preview.login,
        attribution: preview.channel === "bot" ? attribution : null,
      });
      let result: { prUrl: string; prNumber: number; branch: string };
      if (preview.channel === "github") {
        const token = tokenStorage.read();
        if (token === null || preview.login === null || preview.baselineSha === null) {
          throw new Error("登录状态已失效，请刷新后重试");
        }
        result = await submitSignedContribution({
          token,
          login: preview.login,
          plan: preview.plan,
          baselineSha: preview.baselineSha,
          title: titleText,
          body,
        });
      } else {
        result = await submitBotContribution({
          plan: preview.plan,
          title: titleText,
          body,
          turnstileToken,
          statement,
        });
      }
      await recordContribution({
        recordId: event.id,
        branch: result.branch,
        prUrl: result.prUrl,
        prNumber: result.prNumber,
        channel: preview.channel,
        title: titleText,
        targetRevision: preview.plan.eventRecord.revision,
      });
      setSuccess({ prUrl: result.prUrl, prNumber: result.prNumber });
      setPreview(null);
      setConfirmed(false);
      setTurnstileToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "提交失败，请稍后再试");
    } finally {
      setBusy(false);
    }
  }

  const needsTurnstile = preview !== null && preview.channel === "bot" && turnstileSiteKey() !== null;
  const submitDisabled = preview === null || !confirmed || busy || !online || (needsTurnstile && turnstileToken === "");
  const tabButton = (value: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => switchTab(value)}
      className={`min-h-11 rounded-full border px-4 text-sm ${
        tab === value ? "border-accent bg-accent text-white" : "border-line text-ink-2"
      }`}
    >
      {label}
    </button>
  );

  return (
    <section className="space-y-3 rounded-xl border border-line p-4">
      <h2 className="font-serif-cn text-lg font-bold">贡献资料</h2>
      <p className="text-xs text-ink-2">发现资料有误或缺少现场视频？在这里提交修正，审核合并后将同步上线。</p>
      {!online ? <p className="text-sm text-accent">需要联网完成贡献</p> : null}
      <div className="flex gap-2" role="tablist">
        {tabButton("correction", "资料纠错")}
        {tabButton("video", "补充视频")}
      </div>
      {tab === "correction" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="contrib-title" label="演出标题">
            <input id="contrib-title" className={INPUT_CLASS} value={title} disabled={!online} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field id="contrib-date" label="演出日期">
            <input id="contrib-date" className={INPUT_CLASS} value={date} disabled={!online} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field id="contrib-city" label="城市">
            <input id="contrib-city" className={INPUT_CLASS} value={city} disabled={!online} onChange={(e) => setCity(e.target.value)} />
          </Field>
          <Field id="contrib-region" label="地区">
            <input id="contrib-region" className={INPUT_CLASS} value={region} disabled={!online} onChange={(e) => setRegion(e.target.value)} />
          </Field>
          <Field id="contrib-venue" label="场馆">
            <input id="contrib-venue" className={INPUT_CLASS} value={venue} disabled={!online} onChange={(e) => setVenue(e.target.value)} />
          </Field>
          <Field id="contrib-address" label="地址">
            <input id="contrib-address" className={INPUT_CLASS} value={address} disabled={!online} onChange={(e) => setAddress(e.target.value)} />
          </Field>
        </div>
      ) : (
        <div className="grid gap-3">
          <Field id="contrib-video-url" label="视频链接">
            <input id="contrib-video-url" className={INPUT_CLASS} value={videoUrl} disabled={!online} placeholder="https://www.bilibili.com/video/BV…" onChange={(e) => setVideoUrl(e.target.value)} />
          </Field>
          <Field id="contrib-video-label" label="视频标题">
            <input id="contrib-video-label" className={INPUT_CLASS} value={videoLabel} disabled={!online} onChange={(e) => setVideoLabel(e.target.value)} />
          </Field>
        </div>
      )}
      <Field id="contrib-statement" label="修改说明">
        <textarea id="contrib-statement" className={INPUT_CLASS} rows={3} value={statement} disabled={!online} placeholder="来源与依据（至少 10 个字）" onChange={(e) => setStatement(e.target.value)} />
      </Field>
      {tab === "correction" ? (
        <Field id="contrib-evidence" label="佐证链接（可选）">
          <input id="contrib-evidence" className={INPUT_CLASS} value={evidenceUrl} disabled={!online} placeholder="https://…" onChange={(e) => setEvidenceUrl(e.target.value)} />
        </Field>
      ) : null}
      <button type="button" className={PRIMARY_CLASS} disabled={!online || busy} onClick={() => void handlePreview()}>
        预览变更
      </button>
      {error ? (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      ) : null}
      {preview ? (
        <div className="space-y-3">
          <div data-testid="contribution-diff">
            <DiffView scenario={preview.plan.scenario} changes={preview.changes} link={preview.link} />
          </div>
          <p className="text-xs text-ink-2">
            {preview.channel === "github"
              ? `提交通道：GitHub 署名（@${preview.login ?? "unknown"}）`
              : "提交通道：无账号代提交（由维护者机器人代为创建 PR，显示为未验证）"}
          </p>
          {preview.channel === "bot" ? (
            <>
              <Field id="contrib-attribution" label="署名（可选）">
                <input id="contrib-attribution" className={INPUT_CLASS} value={attribution} onChange={(e) => setAttribution(e.target.value)} />
              </Field>
              <TurnstileWidget onToken={setTurnstileToken} />
            </>
          ) : null}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            我已确认以上内容真实准确
          </label>
          {duplicate ? (
            <div className="space-y-2 rounded-lg border border-accent p-3 text-sm">
              <p>该演出已有进行中的贡献 PR #{duplicate.prNumber}，仍要提交新的吗？</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={PRIMARY_CLASS}
                  onClick={() => {
                    setDuplicate(null);
                    void handleSubmit(true);
                  }}
                >
                  仍然提交
                </button>
                <button type="button" className="min-h-11 rounded-full border border-line px-4 text-sm" onClick={() => setDuplicate(null)}>
                  取消
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className={PRIMARY_CLASS} disabled={submitDisabled} onClick={() => void handleSubmit()}>
              {busy ? "提交中…" : "提交贡献"}
            </button>
          )}
        </div>
      ) : null}
      {success ? (
        <div className="space-y-1 rounded-lg border border-line bg-surface p-3 text-sm">
          <p>提交成功！PR #{success.prNumber} 已创建。</p>
          <p className="space-x-3">
            <a href={success.prUrl} target="_blank" rel="noreferrer" className="text-accent">
              查看 PR
            </a>
            <Link to="/me/contributions" className="text-accent">
              前往「我的贡献」
            </Link>
          </p>
        </div>
      ) : null}
    </section>
  );
}
```

- [ ] **Step 8: 挂载到详情页并更新 LinkList 空态**

`apps/web/src/routes/EventDetailPage.tsx`：import 区新增 `import { ContributionPanel } from "../components/ContributionPanel";`（置于 `../components/EmptyState` 之前保持字母序），并在现场视频 `</section>` 之后插入面板：

```tsx
      </section>
      <ContributionPanel event={event} />
      <p className="text-xs text-ink-2">
```

`apps/web/src/components/LinkList.tsx`：空态文案替换为：

```tsx
    return <p className="text-sm text-ink-2">暂无关联视频，欢迎通过下方贡献面板补充。</p>;
```

- [ ] **Step 9: 运行测试与 typecheck**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionDiff.test.ts src/__tests__/contributionStore.test.ts src/__tests__/contributionPanel.test.tsx`
Expected: PASS（4 + 5 + 4 个用例全绿）。

Run: `pnpm --filter web exec vitest run`
Expected: 全量 PASS（无既有用例回归）。

Run: `pnpm --filter web typecheck`
Expected: EXIT 0。

- [ ] **Step 10: 提交**

```bash
git add apps/web/src/lib/db.ts apps/web/src/lib/contribution/diff.ts apps/web/src/lib/contribution/store.ts apps/web/src/components/DiffView.tsx apps/web/src/components/ContributionPanel.tsx apps/web/src/routes/EventDetailPage.tsx apps/web/src/components/LinkList.tsx apps/web/src/__tests__/contributionDiff.test.ts apps/web/src/__tests__/contributionStore.test.ts apps/web/src/__tests__/contributionPanel.test.tsx
git commit -m "feat: 新增详情页贡献面板与本地贡献记录"
```

---

### Task 8: 我的贡献页 + 状态刷新 + 导航

**Files:**
- Create: `apps/web/src/routes/ContributionsPage.tsx`
- Modify: `apps/web/src/app/App.tsx`（新增 `/me/contributions` 路由）
- Modify: `apps/web/src/components/Shell.tsx`（导航新增「我的贡献」）
- Test: `apps/web/src/__tests__/contributionsPage.test.tsx`

**Interfaces:**
- Consumes: T7 `store.ts` 的 `listContributions` / `refreshContributionStatuses` / `markPublishedContributions`；T5 `getPullState`（经 store 间接使用）；`useCatalogStore` 的 `events`（提供 recordId → revision 映射，用于把 `merged` 标为 `published`）。
- Produces: 路由 `/me/contributions`（面板成功态深链与 Shell 导航指向此路径）。
- 页面行为：挂载时 `listContributions` → `markPublishedContributions(revisions)` → 重列（`published` 判定 = 本地已同步记录的 revision ≥ `targetRevision`）；「刷新状态」按钮对 `pr_open` 行调用 `getPullState`（merged→`merged`、closed→`closed`），失败行数提示但不阻断；状态文案：`进行中` / `已合并 · 等待发布` / `已发布` / `已关闭`；空态复用 `EmptyState`；行内展示通道、日期、PR 外链与演出深链。

- [ ] **Step 1: 写失败测试**

`apps/web/src/__tests__/contributionsPage.test.tsx`：

```tsx
import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContributionsPage } from "../routes/ContributionsPage";
import { useCatalogStore } from "../lib/catalogStore";
import { db } from "../lib/db";
import { getPullState } from "../lib/contribution/githubDirect";

vi.mock("../lib/contribution/githubDirect", () => ({
  getPullState: vi.fn(),
}));

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

const EVENT: EventRecord = {
  schemaVersion: 1,
  id: EVENT_ID,
  kind: "event",
  revision: 5,
  updatedAt: "2026-11-30T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "EP巡演",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: null },
    setlistStatus: "partial",
    setlist: [],
    links: [],
  },
};

const BASE_ROW = {
  recordId: EVENT_ID,
  branch: "contribute/evt-1",
  prUrl: "https://github.com/solar-42/fddm/pull/1",
  prNumber: 1,
  status: "pr_open",
  channel: "bot" as const,
  title: "资料修正：长春站巡演",
  targetRevision: 6,
  createdAt: 1,
  updatedAt: 1,
};

beforeEach(async () => {
  await db.contributions.clear();
  vi.mocked(getPullState).mockReset();
  useCatalogStore.setState({
    ready: true,
    events: [EVENT],
    sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },
  });
});

function renderPage() {
  return render(
    <MemoryRouter>
      <ContributionsPage />
    </MemoryRouter>,
  );
}

describe("ContributionsPage", () => {
  it("shows the empty state without contributions", async () => {
    renderPage();
    expect(await screen.findByText("还没有贡献记录")).toBeInTheDocument();
  });

  it("renders status labels and marks merged contributions published", async () => {
    await db.contributions.add({ ...BASE_ROW, status: "merged", targetRevision: 5 });
    await db.contributions.add({ ...BASE_ROW, recordId: OTHER_ID, prNumber: 2, status: "pr_open" });
    await db.contributions.add({ ...BASE_ROW, recordId: OTHER_ID, prNumber: 3, status: "closed" });
    renderPage();
    expect(await screen.findByText("已发布")).toBeInTheDocument();
    expect(screen.getByText("进行中")).toBeInTheDocument();
    expect(screen.getByText("已关闭")).toBeInTheDocument();
  });

  it("refreshes open contributions on demand", async () => {
    await db.contributions.add({ ...BASE_ROW, prNumber: 4, targetRevision: 9 });
    vi.mocked(getPullState).mockResolvedValue({ state: "closed", merged: true, mergeable: null });
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("进行中")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "刷新状态" }));
    expect(await screen.findByText("已合并 · 等待发布")).toBeInTheDocument();
    expect(vi.mocked(getPullState)).toHaveBeenCalledWith(4);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionsPage.test.tsx`
Expected: FAIL（`../routes/ContributionsPage` 不存在）。

- [ ] **Step 3: 实现 ContributionsPage.tsx**

`apps/web/src/routes/ContributionsPage.tsx`：

```tsx
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { EmptyState } from "../components/EmptyState";
import { useCatalogStore } from "../lib/catalogStore";
import {
  listContributions,
  markPublishedContributions,
  refreshContributionStatuses,
} from "../lib/contribution/store";
import type { ContributionRow } from "../lib/db";

const STATUS_LABELS: Record<string, string> = {
  pr_open: "进行中",
  merged: "已合并 · 等待发布",
  published: "已发布",
  closed: "已关闭",
};

export function ContributionsPage() {
  const events = useCatalogStore((s) => s.events);
  const [rows, setRows] = useState<ContributionRow[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const revisions = new Map(events.map((event) => [event.id, event.revision]));
      await markPublishedContributions(revisions);
      const next = await listContributions();
      if (!cancelled) {
        setRows(next);
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [events]);

  async function handleRefresh() {
    setBusy(true);
    setNotice(null);
    try {
      const current = await listContributions();
      const result = await refreshContributionStatuses(current);
      const revisions = new Map(useCatalogStore.getState().events.map((event) => [event.id, event.revision]));
      await markPublishedContributions(revisions);
      setRows(await listContributions());
      if (result.failed > 0) setNotice(`有 ${result.failed} 条状态刷新失败，请稍后再试`);
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <p className="text-sm text-ink-2">加载中…</p>;

  return (
    <article className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-serif-cn text-2xl font-bold">我的贡献</h1>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRefresh()}
          className="min-h-11 rounded-full border border-line px-4 text-sm disabled:opacity-50"
        >
          {busy ? "刷新中…" : "刷新状态"}
        </button>
      </header>
      {notice ? (
        <p role="alert" className="text-sm text-accent">
          {notice}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title="还没有贡献记录" hint="在演出详情页提交资料修正或视频补充后会显示在这里" />
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded-xl border border-line bg-surface p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{row.title}</p>
                <span className="shrink-0 rounded bg-line px-1.5 py-0.5 text-xs text-ink-2">
                  {STATUS_LABELS[row.status] ?? row.status}
                </span>
              </div>
              <p className="mt-1 space-x-3 text-xs text-ink-2">
                <span>
                  {row.channel === "github" ? "GitHub 署名" : "无账号代提交"} ·{" "}
                  {new Date(row.createdAt).toISOString().slice(0, 10)}
                </span>
                <a href={row.prUrl} target="_blank" rel="noreferrer" className="text-accent">
                  PR #{row.prNumber}
                </a>
                <Link to={`/events/${row.recordId}`} className="text-accent">
                  查看演出
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
```

- [ ] **Step 4: 接入路由与导航**

`apps/web/src/app/App.tsx`：
- import 区新增（置于 `EventDetailPage` import 之前保持字母序）：

```tsx
import { ContributionsPage } from "../routes/ContributionsPage";
```

- `/settings` 路由之后新增：

```tsx
          <Route path="/me/contributions" element={<ContributionsPage />} />
```

`apps/web/src/components/Shell.tsx`：「全部演出」NavLink 之后新增：

```tsx
          <NavLink to="/me/contributions" className={navClass}>
            我的贡献
          </NavLink>
```

- [ ] **Step 5: 运行测试与 typecheck**

Run: `pnpm --filter web exec vitest run src/__tests__/contributionsPage.test.tsx`
Expected: PASS（3 个用例全绿）。

Run: `pnpm --filter web exec vitest run`
Expected: 全量 PASS。

Run: `pnpm --filter web typecheck`
Expected: EXIT 0。

- [ ] **Step 6: 提交**

```bash
git add apps/web/src/routes/ContributionsPage.tsx apps/web/src/app/App.tsx apps/web/src/components/Shell.tsx apps/web/src/__tests__/contributionsPage.test.tsx
git commit -m "feat: 新增我的贡献页与状态刷新"
```

---

### Task 9: README（状态 / 冒烟 / 部署）与全量门禁

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: T1–T8 全部产物；spec §8（双通道路径、R4/R5 的缺省即跳过语义）与 §8.8（无状态透传豁免）。
- Produces: 与 M1–M3 验收清单同格式的 M5 冒烟清单与部署配置说明；全仓门禁一次全绿记录。

- [ ] **Step 1: 更新「状态」小节**

把 README「## 状态」小节替换为：

```markdown
## 状态

M1 数据层已合入 main；M2 播放层已完成，待真机冒烟。完整设计规范见 [docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md](docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md)。

- ✅ M3 歌词层：Cookie 设置、字幕轨、歌词视图、降级（2026-12-10）
- ✅ M4 离线层：Service Worker 预缓存、断网浏览（2026-12-10）
- ✅ M5 贡献层：双通道路径（GitHub 署名 / 无账号 Worker 代提交）、详情页贡献面板、我的贡献（2026-12-11）
```

- [ ] **Step 2: 追加 M5 冒烟清单**

在 M3 冒烟清单备注之后追加：

```markdown
### M5 贡献冒烟（真实网络）

- [ ] 无账号通道：详情页修改城市 → 预览显示 diff → 勾选确认 → 提交成功出现 PR 链接；upstream 仓库出现标题 `资料修正：…` 的 PR，四段结构与「贡献者：…（未验证）」完整
- [ ] 署名通道：Device Flow 登录后预览/提交 → PR 的 head 为用户 fork 分支；「我的贡献」出现该 PR；上游合并后点「刷新状态」→「已合并 · 等待发布」
- [ ] 发布闭环：资料库同步到含该修订的版本后，我的贡献自动变为「已发布」
- [ ] 视频补充：正常 B站 链接提交成功；b23.tv 短链被拒并提示先解析 BV 号
- [ ] 并发冲突：预览后直接在 GitHub 修改同一记录 → 提交提示「资料已更新，请刷新当前记录后重新编辑」
- [ ] 重复贡献：同一演出已有进行中 PR 时出现行内二次确认
- [ ] 离线：断网时贡献面板显示「需要联网完成贡献」且按钮禁用
- [ ] 限流：短时间大量提交触发「提交过于频繁，请稍后再试」（KV 未绑定时跳过）
```

- [ ] **Step 3: 追加 M5 部署配置小节**

在冒烟清单之后追加：

```markdown
## M5 部署配置

- **GitHub OAuth App（署名通道，Device Flow）**：注册 OAuth App（无需回调地址），Client ID 写入 Pages 构建期环境变量 `VITE_GITHUB_CLIENT_ID`。
- **GitHub App（无账号通道，服务端代提交）**：创建 GitHub App 并安装到 upstream 仓库，权限 Contents: write + Pull requests: write；配置 Worker Secrets `GITHUB_APP_ID`、`GITHUB_APP_PRIVATE_KEY`（PKCS8 PEM）。未配置时无账号提交返回 503 并提示使用 GitHub 通道。
- **Cloudflare Turnstile**：site key → Pages 构建期环境变量 `VITE_TURNSTILE_SITE_KEY`；secret → Worker Secret `TURNSTILE_SECRET`。两侧独立缺省：未配置即跳过校验（本地/自托管构建可用）。
- **KV 限流**：绑定 KV namespace 至 `RATE_LIMIT`；未绑定时跳过限流（fail-open）。
- **安全边界**：所有 `/api/gh/*` 端点无状态透传，不记录、不持久化 GitHub token、设备码与贡献正文；前端 token 仅存 Web Storage（`ntp.github.token`），绝不写入 IndexedDB 或日志。
```

- [ ] **Step 4: 全量门禁**

Run: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`
Expected: 四步全部 EXIT 0（测试全绿，构建产物生成）。

- [ ] **Step 5: 提交**

```bash
git add README.md
git commit -m "docs: 更新 README M5 状态与部署说明"
```

---

## 执行完成定义

- 9 个任务按顺序完成，每任务一个（或以上）中文 conventional commit。
- 全量门禁 `pnpm lint && pnpm typecheck && pnpm test && pnpm build` 全绿。
- 全局约束全部满足：无 fake timers；TS strict + `noUncheckedIndexedAccess`；Cookie 安全规则原样保持；新端点无状态透传；R1–R8 裁决在实现中被逐条落实。
- M5 终审（whole-branch review）后进入 finishing-a-development-branch 流程（合并/推送需用户当场明确批准）。
