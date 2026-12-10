# NextTimePlayer M1（数据层）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付 NextTimePlayer PWA 的数据层：从 fddm Release 同步资料库（全量快照 + 增量、四层校验、原子切换），并可通过搜索/时间轴/筛选/详情页浏览 595 场演出。

**Architecture:** pnpm monorepo。`packages/shared`（zod schema 与常量）← `packages/sync`（发布协议 v3 纯函数同步引擎）← `packages/api`（Hono catalog 镜像，经 Pages Functions 同源暴露）← `apps/web`（React 19 + Vite + Dexie + Zustand + Fuse.js）。同步流程：channel → manifest → snapshot/delta → gz 校验 → 行解析 → stateHash 复核 → 暂存表 → 单事务切换。

**Tech Stack:** TypeScript（strict）、React 19、Vite 7、Tailwind CSS 4、React Router 7、Zustand 5、Dexie 4、Fuse.js 7、zod 4、canonicalize、Hono 4、Vitest 3、fake-indexeddb、@cloudflare Pages Functions（wrangler 4 本地运行）。

**Spec:** `docs/superpowers/specs/2026-12-10-nexttimeplayer-design.md`

## Global Constraints

- Node ≥ 22（`engines` 强制），pnpm workspaces，TypeScript `strict: true`。
- TypeScript 精确钉版 `5.7.2`（TS≥5.8 收紧 `BufferSource`，与计划逐字 `sha256Hex(bytes: ArrayBuffer | Uint8Array)` 签名不兼容；升级需同步适配 crypto.ts）——T1 审查裁定，记录于 SDD 台账。
- 数据协议固定 fddm 发布协议 **v3**（`protocolVersion === 3`，`datasetId === "fddm"`）。
- 哈希算法必须精确复刻 fddm 仓库脚本：
  - `recordHash = sha256_hex(utf8(JCS(record)))`（JCS = RFC 8785，npm `canonicalize`）
  - `stateHash = sha256_hex(utf8(按 id 字典序升序逐条拼接 "id\trecordHash\n"))`
  - 文件校验：字节长度 == descriptor.bytes 且 sha256_hex == descriptor.sha256
- UI 文案全部中文；代码注释最小化（只写非显然的 WHY）。
- 不引入外部 Web 字体；标题衬线栈 `"Songti SC","STSong","Noto Serif CJK SC","SimSun",serif`。
- 日期字符串（`YYYY-MM-DD`）按原样展示，不做时区换算。
- 测试：Vitest；`apps/web` 组件测试环境 jsdom + fake-indexeddb；不引入 Playwright（M2 起）。
- 每个任务结束时提交一次 git（信息用 `feat:`/`test:`/`chore:` 前缀 + 中文主旨）。
- 实现取舍说明：spec §4.2 的 `staging` 表保留并真实使用（事务一写 staging，事务二切换 records + syncMeta）——保证原子性且与设计一致。
- 固定测试夹具（实现时需要联网下载一次，之后提交入库）：
  - snapshot：`https://github.com/solar-42/fddm/releases/download/catalog-r5/snapshot.ndjson.gz`，sha256 `1cbbe746c48e0aedb9ff1e7bb9615af2d79bf279c6436aaab37562b16a21e7bc`，275449 字节
  - manifest：`https://github.com/solar-42/fddm/releases/download/catalog-r5/manifest.json`，sha256 `74dc723c393dec6ff7056e3eb6e6ea4623df2011d909961924eb18e2b8089059`，2259 字节
  - latest：`https://github.com/solar-42/fddm/releases/download/catalog-r5/latest.json`，221 字节
  - 金标值：`stateSha256 = 973bb04cfc22b84a50a905f8da034fb49462125896d174a80a9f9eb810246045`，`recordCount = 609`，`activeRecordCount = 609`，`releaseVersion = 5`

---

## 文件结构总览

```
package.json                      # 根：workspace 脚本 + 共享 devDeps
pnpm-workspace.yaml               # 已存在（apps/*, packages/*）
tsconfig.base.json                # 共享编译选项
eslint.config.mjs                 # flat config
packages/shared/src/
  index.ts                        # 汇总导出
  constants.ts                    # RELEASE_LATEST_URL 等
  crypto.ts                       # sha256Hex
  release.ts                      # channel/manifest/delta/file schema
  record.ts                       # record 外壳 + link/source + event data 子集
packages/sync/src/
  index.ts
  hash.ts                         # canonicalize / recordHash / stateHash
  bytes.ts                        # verifyBytes / gunzip / parseNdjson
  plan.ts                         # pickPlan / mergeRows / 行数断言 / validateRows
  canonicalize.d.ts               # canonicalize 的模块声明
packages/api/src/
  index.ts                        # createApiApp
  catalog.ts                      # 镜像路由与边缘缓存
apps/web/
  wrangler.toml                   # Pages 配置
  vite.config.ts / vitest.config.ts / tsconfig.json
  index.html
  functions/types.d.ts            # PagesFunction 全局类型
  functions/api/[[path]].ts       # Pages Functions → @nexttimeplayer/api
  src/main.tsx  src/index.css
  src/app/App.tsx                 # Shell + 路由（导出 AppRoutes 供测试）
  src/lib/api.ts                  # catalogApi 客户端
  src/lib/db.ts                   # Dexie
  src/lib/sync.ts                 # 同步编排（节流/校验/切换）
  src/lib/catalogStore.ts         # Zustand 目录 store + 派生索引
  src/lib/search.ts               # Fuse 索引构建与查询
  src/lib/format.ts               # 类型/状态中文标签
  src/components/{Shell,EventCard,YearTimeline,FilterBar,SearchBox,SetlistPanel,LinkList,EmptyState}.tsx
  src/routes/{HomePage,EventsPage,EventDetailPage,SettingsPage}.tsx
packages/*/src/**/__tests__/      # 各包单测
.github/workflows/ci.yml          # lint/typecheck/test/build
```

---

### Task 1: 根工具链 + packages/shared（schema、常量、sha256Hex）

**Files:**
- Create: `package.json`（覆盖现有内容）、`tsconfig.base.json`
- Create: `packages/shared/package.json`、`packages/shared/tsconfig.json`
- Create: `packages/shared/src/constants.ts`、`crypto.ts`、`release.ts`、`record.ts`、`index.ts`
- Test: `packages/shared/src/__tests__/schemas.test.ts`、`crypto.test.ts`
- Fixtures: `packages/shared/src/__tests__/fixtures/latest.json`、`manifest.json`、`README.md`

**Interfaces:**
- Consumes: 无（首个任务）
- Produces（后续任务依赖）:
  - `fileDescriptorSchema` / `FileDescriptor {path,bytes,sha256}`
  - `deltaDescriptorSchema` / `DeltaDescriptor {fromVersion,fromStateSha256,changedRecordCount,file}`
  - `channelSchema` / `ReleaseChannel`、`manifestSchema` / `ReleaseManifest`
  - `recordShellSchema` / `PublicRecord`、`eventRecordSchema` / `EventRecord`、`recordLinkSchema` / `RecordLink`
  - `sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string>`
  - 常量：`DATASET_ID`、`RELEASE_LATEST_URL`、`RELEASE_ASSET_BASE`、`SYNC_CHECK_INTERVAL_MS`

- [ ] **Step 1: 下载固定测试夹具并校验**

```bash
cd "/Users/chenbin/Documents/个人项目/NextTimePlayer"
mkdir -p packages/shared/src/__tests__/fixtures
cd packages/shared/src/__tests__/fixtures
curl -fsSL -o latest.json "https://github.com/solar-42/fddm/releases/download/catalog-r5/latest.json"
curl -fsSL -o manifest.json "https://github.com/solar-42/fddm/releases/download/catalog-r5/manifest.json"
shasum -a 256 latest.json manifest.json
# 期望 manifest.json 的 sha256 = 74dc723c393dec6ff7056e3eb6e6ea4623df2011d909961924eb18e2b8089059，字节数 2259
# 若不一致立即中止并告知用户（上游可能重写了资产）
```

写 `fixtures/README.md`：

```markdown
测试夹具来自 fddm 公共资料库（CC BY 4.0，https://github.com/solar-42/fddm ，
整理者：蛋黄猫、Ray），版本 catalog-r5，仅用于协议解析测试。
```

- [ ] **Step 2: 写根配置**

`package.json`（整体覆盖）：

```json
{
  "name": "nexttimeplayer-pwa",
  "private": true,
  "version": "0.1.0",
  "description": "基于 fddm 公共资料库的房东的猫现场演出 PWA 音频播放器",
  "packageManager": "pnpm@10.15.0",
  "engines": { "node": ">=22" },
  "scripts": {
    "dev": "pnpm --filter web dev",
    "dev:api": "pnpm --filter web dev:api",
    "build": "pnpm --filter web build",
    "test": "pnpm -r test",
    "typecheck": "pnpm -r typecheck",
    "lint": "eslint ."
  },
  "devDependencies": {
    "@types/node": "^22.10.0",
    "typescript": "5.7.2",
    "vitest": "^3.2.0",
    "eslint": "^9.29.0",
    "@eslint/js": "^9.29.0",
    "typescript-eslint": "^8.34.0"
  }
}
```

`tsconfig.base.json`：

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "noUncheckedIndexedAccess": true,
    "noEmit": true
  }
}
```

- [ ] **Step 3: 写 shared 包清单**

`packages/shared/package.json`：

```json
{
  "name": "@nexttimeplayer/shared",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": { "zod": "^4.0.0" }
}
```

`packages/shared/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src"]
}
```

（`vitest`、`typescript` 由根 devDeps 提供，pnpm 会把工作区根的 `node_modules/.bin` 加入脚本 PATH，测试文件里 `import ... from "vitest"` 沿目录链向上解析到根 `node_modules`。）

- [ ] **Step 4: 先写失败测试**

`packages/shared/src/__tests__/crypto.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../crypto";

describe("sha256Hex", () => {
  it("matches the NIST vector for 'abc'", async () => {
    const hex = await sha256Hex(new TextEncoder().encode("abc"));
    expect(hex).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
```

`packages/shared/src/__tests__/schemas.test.ts`：

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { channelSchema, manifestSchema } from "../release";
import { eventRecordSchema, recordShellSchema } from "../record";

const fixtures = join(__dirname, "fixtures");
const readJson = (name: string) => JSON.parse(readFileSync(join(fixtures, name), "utf8"));

describe("release schemas", () => {
  it("parses the real channel document", () => {
    const channel = channelSchema.parse(readJson("latest.json"));
    expect(channel.protocolVersion).toBe(3);
    expect(channel.releaseVersion).toBe(5);
    expect(channel.datasetId).toBe("fddm");
  });

  it("parses the real manifest document", () => {
    const manifest = manifestSchema.parse(readJson("manifest.json"));
    expect(manifest.recordCount).toBe(609);
    expect(manifest.activeRecordCount).toBe(609);
    expect(manifest.stateSha256).toBe(
      "973bb04cfc22b84a50a905f8da034fb49462125896d174a80a9f9eb810246045",
    );
  });

  it("rejects unknown protocol versions", () => {
    const doc = { ...readJson("latest.json"), protocolVersion: 4 };
    expect(() => channelSchema.parse(doc)).toThrow();
  });
});

describe("record schemas", () => {
  const base = {
    schemaVersion: 1,
    id: "16971286-a372-577c-9979-08dbdd8cef45",
    kind: "event",
    revision: 5,
    updatedAt: "2026-11-30T15:02:45.053Z",
    sources: [
      { sourceId: "2b45e5cf-d296-5b9c-bdfb-7ed10610a876", locator: "sheet=000001; key=test", fields: ["/data"] },
    ],
    data: {
      title: "房东的猫“关于彻夜不眠的事情”年度巡演（长春站）",
      artistIds: ["1ca4258d-4ec2-56a0-a2a0-d32eb9caaf78"],
      performanceType: "concert",
      originalType: "EP巡演",
      status: "unknown",
      time: { date: "2022-07-29", startsAt: null, timeZone: null },
      location: {
        mode: "physical",
        countryCode: null,
        region: "吉林",
        city: "长春",
        venue: "GIGO演艺广场",
        address: "长春",
        coordinates: null,
        mapUrl: null,
      },
      setlistStatus: "partial",
      setlist: [
        {
          id: "49307814-94f9-5696-b157-decd1cfc3a2e",
          position: 1,
          section: "main",
          performerIds: ["1ca4258d-4ec2-56a0-a2a0-d32eb9caaf78"],
          parts: [{ songId: null, title: "一则废话", recordingId: null }],
          note: null,
        },
      ],
      links: [
        {
          label: "【房东的猫】2022.7.29 关于彻夜不眠的事情 全国巡演长春站",
          url: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
          kind: "other",
        },
      ],
    },
  };

  it("parses a real event record shell", () => {
    expect(recordShellSchema.safeParse(base).success).toBe(true);
    expect(eventRecordSchema.safeParse(base).success).toBe(true);
  });

  it("rejects non-https links", () => {
    const doc = structuredClone(base);
    (doc.data.links as Array<{ url: string }>)[0]!.url = "http://example.com";
    expect(eventRecordSchema.safeParse(doc).success).toBe(false);
  });
});
```

- [ ] **Step 5: 安装并运行测试，确认失败**

```bash
cd "/Users/chenbin/Documents/个人项目/NextTimePlayer"
pnpm install
pnpm --filter @nexttimeplayer/shared test
```

预期：FAIL，报 `Cannot find module '../crypto'`（实现尚未编写）。

- [ ] **Step 6: 实现 shared 源码**

`packages/shared/src/constants.ts`：

```ts
export const DATASET_ID = "fddm" as const;
export const RELEASE_OWNER = "solar-42" as const;
export const RELEASE_REPO = "fddm" as const;
export const RELEASE_LATEST_URL = `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest/download/latest.json`;
export const RELEASE_ASSET_BASE = `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest/download/`;
export const SYNC_CHECK_INTERVAL_MS = 30 * 60 * 1000;
```

`packages/shared/src/crypto.ts`：

```ts
export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
```

`packages/shared/src/release.ts`：

```ts
import { z } from "zod";

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const fileDescriptorSchema = z.object({
  path: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: sha256Schema,
});
export type FileDescriptor = z.infer<typeof fileDescriptorSchema>;

export const packedFileDescriptorSchema = fileDescriptorSchema.extend({
  uncompressedBytes: z.number().int().nonnegative().optional(),
});
export type PackedFileDescriptor = z.infer<typeof packedFileDescriptorSchema>;

export const deltaDescriptorSchema = z.object({
  fromVersion: z.number().int().positive(),
  fromStateSha256: sha256Schema,
  changedRecordCount: z.number().int().nonnegative(),
  file: packedFileDescriptorSchema,
});
export type DeltaDescriptor = z.infer<typeof deltaDescriptorSchema>;

export const channelSchema = z.object({
  documentType: z.literal("channel"),
  protocolVersion: z.literal(3),
  datasetId: z.literal("fddm"),
  releaseVersion: z.number().int().positive(),
  manifest: fileDescriptorSchema,
});
export type ReleaseChannel = z.infer<typeof channelSchema>;

export const manifestSchema = z
  .object({
    documentType: z.literal("manifest"),
    protocolVersion: z.literal(3),
    recordSchemaVersion: z.union([z.literal(1), z.literal(2)]),
    datasetId: z.literal("fddm"),
    releaseVersion: z.number().int().positive(),
    previousReleaseVersion: z.number().int().positive().nullable(),
    sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
    publishedAt: z.string().min(1),
    summary: z.string(),
    stateSha256: sha256Schema,
    recordCount: z.number().int().nonnegative(),
    activeRecordCount: z.number().int().nonnegative(),
    snapshot: packedFileDescriptorSchema,
    deltas: z.array(deltaDescriptorSchema),
    media: z.object({ fileCount: z.number().int().nonnegative(), totalBytes: z.number().int().nonnegative() }),
  })
  .passthrough();
export type ReleaseManifest = z.infer<typeof manifestSchema>;
```

`packages/shared/src/record.ts`：

```ts
import { z } from "zod";

export const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

const httpsUrlSchema = z.string().refine(
  (s) => {
    if (!s.startsWith("https://")) return false;
    try {
      new URL(s);
      return true;
    } catch {
      return false;
    }
  },
  { message: "必须是合法的 https URL" },
);

export const sourceRefSchema = z.object({
  sourceId: uuidSchema,
  locator: z.string().max(2000).nullable(),
  fields: z.array(z.string()).min(1),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

export const recordLinkSchema = z.object({
  label: z.string().min(1).max(2000),
  url: httpsUrlSchema,
  kind: z.enum(["official", "ticket", "video", "audio", "lyrics", "image", "other"]),
});
export type RecordLink = z.infer<typeof recordLinkSchema>;

export const recordShellSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  id: uuidSchema,
  kind: z.enum([
    "artist",
    "source",
    "song",
    "recording",
    "album",
    "event",
    "lyrics",
    "media",
    "tombstone",
  ]),
  revision: z.number().int().positive(),
  updatedAt: z.string().min(1),
  sources: z.array(sourceRefSchema),
  data: z.record(z.string(), z.unknown()),
});
export type PublicRecord = z.infer<typeof recordShellSchema>;

export const setlistPartSchema = z
  .object({
    songId: uuidSchema.nullable().optional(),
    title: z.string(),
    recordingId: uuidSchema.nullable().optional(),
  })
  .passthrough();

export const setlistEntrySchema = z
  .object({
    id: uuidSchema,
    position: z.number().int().positive(),
    section: z.string(),
    parts: z.array(setlistPartSchema).min(1),
    note: z.string().nullable().optional(),
  })
  .passthrough();
export type SetlistEntry = z.infer<typeof setlistEntrySchema>;

export const eventDataSchema = z
  .object({
    title: z.string(),
    artistIds: z.array(uuidSchema),
    performanceType: z.string(),
    originalType: z.string(),
    status: z.string(),
    time: z
      .object({
        date: z.string().nullable(),
        startsAt: z.string().nullable().optional(),
        timeZone: z.string().nullable().optional(),
      })
      .passthrough(),
    location: z
      .object({
        mode: z.string(),
        city: z.string().nullable(),
        region: z.string().nullable(),
        venue: z.string().nullable(),
        address: z.string().nullable(),
      })
      .passthrough(),
    setlistStatus: z.string(),
    setlist: z.array(setlistEntrySchema),
    links: z.array(recordLinkSchema),
  })
  .passthrough();
export type EventData = z.infer<typeof eventDataSchema>;

export const eventRecordSchema = recordShellSchema.extend({
  kind: z.literal("event"),
  data: eventDataSchema,
});
export type EventRecord = z.infer<typeof eventRecordSchema>;
```

`packages/shared/src/index.ts`：

```ts
export * from "./constants";
export * from "./crypto";
export * from "./release";
export * from "./record";
```

- [ ] **Step 7: 运行测试确认通过**

```bash
pnpm --filter @nexttimeplayer/shared test       # 期望全绿
pnpm --filter @nexttimeplayer/shared typecheck  # 期望无输出错误
```

- [ ] **Step 8: 提交**

```bash
git add -A
git commit -m "feat: 建立 shared 包（fddm v3 schema、sha256Hex、真实夹具）"
```

---

### Task 2: packages/sync（哈希、字节校验、增量计划与应用）

**Files:**
- Create: `packages/sync/package.json`、`packages/sync/tsconfig.json`
- Create: `packages/sync/src/hash.ts`、`bytes.ts`、`plan.ts`、`canonicalize.d.ts`、`index.ts`
- Test: `packages/sync/src/__tests__/hash.golden.test.ts`、`plan.test.ts`
- Fixtures: `packages/sync/src/__tests__/fixtures/snapshot.ndjson.gz`、`manifest.json`、`README.md`

**Interfaces:**
- Consumes: `@nexttimeplayer/shared` 的 `PublicRecord`、`ReleaseManifest`、`DeltaDescriptor`、`FileDescriptor`、`sha256Hex`、`recordShellSchema`
- Produces:
  - `canonicalizeRecord(v: unknown): string`
  - `recordHash(record: unknown): Promise<string>`
  - `stateHash(records: PublicRecord[]): Promise<string>`
  - `verifyBytes(bytes: Uint8Array, descriptor: FileDescriptor): Promise<void>`
  - `gunzip(bytes: Uint8Array): Promise<Uint8Array>`
  - `parseNdjson(text: string): unknown[]`
  - `validateRows(rows: unknown[]): PublicRecord[]`
  - `assertSnapshotRows(rows: PublicRecord[], manifest: ReleaseManifest): void`
  - `assertDeltaRows(rows: PublicRecord[], delta: DeltaDescriptor): void`
  - `pickPlan(manifest, local: LocalState): SyncPlan`，其中 `LocalState {releaseVersion: number|null; stateSha256: string|null}`，`SyncPlan = {kind:"up-to-date"} | {kind:"delta"; delta: DeltaDescriptor} | {kind:"snapshot"}`
  - `mergeRows(base: PublicRecord[], rows: PublicRecord[]): PublicRecord[]`

- [ ] **Step 1: 下载 sync 夹具**

```bash
cd "/Users/chenbin/Documents/个人项目/NextTimePlayer"
mkdir -p packages/sync/src/__tests__/fixtures
cd packages/sync/src/__tests__/fixtures
curl -fsSL -o snapshot.ndjson.gz "https://github.com/solar-42/fddm/releases/download/catalog-r5/snapshot.ndjson.gz"
cp ../../../../shared/src/__tests__/fixtures/manifest.json ./manifest.json
shasum -a 256 snapshot.ndjson.gz
# 期望 1cbbe746c48e0aedb9ff1e7bb9615af2d79bf279c6436aaab37562b16a21e7bc；不一致则中止
```

把 Task 1 的 `fixtures/README.md` 复制到本目录（同样署名说明）。

- [ ] **Step 2: 写包清单**

`packages/sync/package.json`：

```json
{
  "name": "@nexttimeplayer/sync",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@nexttimeplayer/shared": "workspace:*",
    "canonicalize": "^2.0.0"
  }
}
```

`packages/sync/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "types": ["node"] },
  "include": ["src"]
}
```

- [ ] **Step 3: 先写失败测试**

`packages/sync/src/__tests__/hash.golden.test.ts`：

```ts
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { manifestSchema, sha256Hex } from "@nexttimeplayer/shared";
import { gunzip, parseNdjson, verifyBytes } from "../bytes";
import { validateRows, assertSnapshotRows } from "../plan";
import { stateHash } from "../hash";

const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));
const manifestBytes = new Uint8Array(readFileSync(join(fixtures, "manifest.json")));
const snapshotBytes = new Uint8Array(readFileSync(join(fixtures, "snapshot.ndjson.gz")));

describe("golden path against catalog-r5", () => {
  it("verifies snapshot bytes against the manifest descriptor", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    await expect(verifyBytes(snapshotBytes, manifest.snapshot)).resolves.toBeUndefined();
  });

  it("recomputes the official state hash bit-for-bit", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    const rows = validateRows(parseNdjson(new TextDecoder().decode(await gunzip(snapshotBytes))));
    assertSnapshotRows(rows, manifest);
    expect(rows).toHaveLength(609);
    await expect(stateHash(rows)).resolves.toBe(manifest.stateSha256);
  });

  it("rejects a tampered byte stream", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    const tampered = new Uint8Array(snapshotBytes);
    tampered[10] = (tampered[10] ?? 0) ^ 0xff;
    await expect(verifyBytes(tampered, manifest.snapshot)).rejects.toThrow();
  });

  it("pins the official r5 release literals", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    expect(manifestBytes.byteLength).toBe(2259);
    expect(snapshotBytes.byteLength).toBe(275449);
    expect(await sha256Hex(snapshotBytes)).toBe(
      "1cbbe746c48e0aedb9ff1e7bb9615af2d79bf279c6436aaab37562b16a21e7bc",
    );
    expect(manifest.stateSha256).toBe(
      "973bb04cfc22b84a50a905f8da034fb49462125896d174a80a9f9eb810246045",
    );
    expect(manifest.recordCount).toBe(609);
  });

  it("rejects a size-mismatched descriptor", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    const wrong = { ...manifest.snapshot, bytes: manifest.snapshot.bytes + 1 };
    await expect(verifyBytes(snapshotBytes, wrong)).rejects.toThrow("size mismatch");
  });
});
```

`packages/sync/src/__tests__/plan.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import type { DeltaDescriptor, PublicRecord, ReleaseManifest } from "@nexttimeplayer/shared";
import { assertDeltaRows, mergeRows, pickPlan } from "../plan";
import { stateHash } from "../hash";

const manifestStub = {
  releaseVersion: 5,
  stateSha256: "a".repeat(64),
  deltas: [
    {
      fromVersion: 4,
      fromStateSha256: "b".repeat(64),
      changedRecordCount: 1,
      file: { path: "x", bytes: 1, sha256: "c".repeat(64) },
    },
  ],
} as unknown as ReleaseManifest;

function rec(id: string, revision: number, kind: PublicRecord["kind"] = "event"): PublicRecord {
  return {
    schemaVersion: 1,
    id,
    kind,
    revision,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: { revisionMarker: revision },
  };
}

describe("pickPlan", () => {
  it("is up-to-date when version and hash both match", () => {
    expect(pickPlan(manifestStub, { releaseVersion: 5, stateSha256: "a".repeat(64) })).toEqual({
      kind: "up-to-date",
    });
  });

  it("chooses the delta when base version and base hash both match", () => {
    const plan = pickPlan(manifestStub, { releaseVersion: 4, stateSha256: "b".repeat(64) });
    expect(plan.kind).toBe("delta");
    if (plan.kind === "delta") expect(plan.delta.fromVersion).toBe(4);
  });

  it("falls back to snapshot on hash mismatch", () => {
    expect(pickPlan(manifestStub, { releaseVersion: 4, stateSha256: "f".repeat(64) }).kind).toBe("snapshot");
  });

  it("falls back to snapshot for a fresh client", () => {
    expect(pickPlan(manifestStub, { releaseVersion: null, stateSha256: null }).kind).toBe("snapshot");
  });
});

describe("mergeRows", () => {
  const a = rec("11111111-1111-4111-8111-111111111111", 1);
  const b = rec("22222222-2222-4222-8222-222222222222", 1);
  const b2 = rec("22222222-2222-4222-8222-222222222222", 2);
  const tomb = rec("33333333-3333-4333-8333-333333333333", 1, "tombstone");

  it("upserts rows by id and keeps tombstones as records", () => {
    const merged = mergeRows([a, b], [b2, tomb]);
    expect(merged).toHaveLength(3);
    expect(merged.find((r) => r.id === b.id)?.revision).toBe(2);
  });

  it("is stable when replaying a delta onto its own result", async () => {
    const merged = mergeRows([a, b], [b2]);
    expect(await stateHash(merged)).toBe(await stateHash(mergeRows(merged, [b2])));
  });

  it("rejects duplicate ids inside one delta", () => {
    expect(() => mergeRows([a], [b, b2, b2])).toThrow(/duplicate record id/);
  });

  it("assertDeltaRows enforces changedRecordCount", () => {
    const delta = manifestStub.deltas[0] as DeltaDescriptor;
    expect(() => assertDeltaRows([b2, tomb], delta)).toThrow(/delta count mismatch/);
    expect(() => assertDeltaRows([b2], delta)).not.toThrow();
  });
});
```

- [ ] **Step 4: 安装并运行测试，确认失败**

```bash
cd "/Users/chenbin/Documents/个人项目/NextTimePlayer"
pnpm install
pnpm --filter @nexttimeplayer/sync test
```

预期：FAIL，报 `Cannot find module '../bytes'`（及 `../plan`、`../hash`）。

- [ ] **Step 5: 实现 sync 源码**

`packages/sync/src/canonicalize.d.ts`：

```ts
declare module "canonicalize" {
  export default function canonicalize(value: unknown): string | undefined;
}
```

`packages/sync/src/hash.ts`：

```ts
import canonicalize from "canonicalize";
import { sha256Hex, type PublicRecord } from "@nexttimeplayer/shared";

const encoder = new TextEncoder();

export function canonicalizeRecord(value: unknown): string {
  const out = canonicalize(value);
  if (out === undefined) throw new Error("JCS canonicalization returned undefined");
  return out;
}

export function recordHash(record: unknown): Promise<string> {
  return sha256Hex(encoder.encode(canonicalizeRecord(record)));
}

export async function stateHash(records: PublicRecord[]): Promise<string> {
  const sorted = [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const lines = await Promise.all(
    sorted.map(async (r) => `${r.id}\t${await recordHash(r)}\n`),
  );
  return sha256Hex(encoder.encode(lines.join("")));
}
```

`packages/sync/src/bytes.ts`：

```ts
import { sha256Hex, type FileDescriptor } from "@nexttimeplayer/shared";

export async function verifyBytes(bytes: Uint8Array, descriptor: FileDescriptor): Promise<void> {
  if (bytes.byteLength !== descriptor.bytes) {
    throw new Error(`size mismatch: expected ${descriptor.bytes}, got ${bytes.byteLength}`);
  }
  const actual = await sha256Hex(bytes);
  if (actual !== descriptor.sha256) {
    throw new Error(`sha256 mismatch: expected ${descriptor.sha256}, got ${actual}`);
  }
}

export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function parseNdjson(text: string): unknown[] {
  const rows: unknown[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line.trim().length === 0) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      throw new Error(`invalid NDJSON at line ${i + 1}`);
    }
  }
  return rows;
}
```

`packages/sync/src/plan.ts`：

```ts
import {
  recordShellSchema,
  type DeltaDescriptor,
  type PublicRecord,
  type ReleaseManifest,
} from "@nexttimeplayer/shared";

export interface LocalState {
  releaseVersion: number | null;
  stateSha256: string | null;
}

export type SyncPlan =
  | { kind: "up-to-date" }
  | { kind: "delta"; delta: DeltaDescriptor }
  | { kind: "snapshot" };

export function pickPlan(manifest: ReleaseManifest, local: LocalState): SyncPlan {
  if (local.releaseVersion === manifest.releaseVersion && local.stateSha256 === manifest.stateSha256) {
    return { kind: "up-to-date" };
  }
  if (local.releaseVersion !== null && local.stateSha256 !== null) {
    const delta = manifest.deltas.find(
      (d) => d.fromVersion === local.releaseVersion && d.fromStateSha256 === local.stateSha256,
    );
    if (delta) return { kind: "delta", delta };
  }
  return { kind: "snapshot" };
}

export function validateRows(rows: unknown[]): PublicRecord[] {
  return rows.map((row, index) => {
    const parsed = recordShellSchema.safeParse(row);
    if (!parsed.success) {
      throw new Error(`invalid record at row ${index + 1}: ${parsed.error.issues[0]?.message ?? "unknown"}`);
    }
    return parsed.data;
  });
}

export function assertSnapshotRows(rows: PublicRecord[], manifest: ReleaseManifest): void {
  if (rows.length !== manifest.recordCount) {
    throw new Error(`recordCount mismatch: expected ${manifest.recordCount}, got ${rows.length}`);
  }
  const active = rows.filter((r) => r.kind !== "tombstone").length;
  if (active !== manifest.activeRecordCount) {
    throw new Error(`activeRecordCount mismatch: expected ${manifest.activeRecordCount}, got ${active}`);
  }
}

export function assertDeltaRows(rows: PublicRecord[], delta: DeltaDescriptor): void {
  if (rows.length !== delta.changedRecordCount) {
    throw new Error(`delta count mismatch: expected ${delta.changedRecordCount}, got ${rows.length}`);
  }
}

export function mergeRows(base: PublicRecord[], rows: PublicRecord[]): PublicRecord[] {
  const map = new Map(base.map((r) => [r.id, r] as const));
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error(`duplicate record id in delta: ${row.id}`);
    seen.add(row.id);
    map.set(row.id, row);
  }
  return [...map.values()];
}
```

`packages/sync/src/index.ts`：

```ts
export * from "./hash";
export * from "./bytes";
export * from "./plan";
```

- [ ] **Step 6: 运行测试确认通过**

```bash
pnpm --filter @nexttimeplayer/sync test       # 期望全绿（stateHash 与官方值一致）
pnpm --filter @nexttimeplayer/sync typecheck  # 无错误
```

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "feat: 同步引擎（JCS recordHash/stateHash、gz 校验、增量计划与合并）含 r5 金标测试"
```

---

### Task 3: packages/api catalog 镜像（Hono）

**Files:**
- Create: `packages/api/package.json`、`packages/api/tsconfig.json`
- Create: `packages/api/src/catalog.ts`、`src/index.ts`
- Test: `packages/api/src/__tests__/catalog.test.ts`

**Interfaces:**
- Consumes: `@nexttimeplayer/shared` 的 `RELEASE_LATEST_URL`、`RELEASE_ASSET_BASE`、`channelSchema`、`manifestSchema`、`sha256Hex`
- Produces:
  - `createApiApp(deps?: { fetchUpstream?: typeof fetch }): Hono`
  - 端点契约：`GET /api/catalog/latest`、`GET /api/catalog/manifest`、`GET /api/catalog/snapshot?sha256=`、`GET /api/catalog/delta?from=N&sha256=`；全部带 `Access-Control-Allow-Origin: *`

- [ ] **Step 1: 写包清单**

`packages/api/package.json`：

```json
{
  "name": "@nexttimeplayer/api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@nexttimeplayer/shared": "workspace:*",
    "hono": "^4.7.0"
  }
}
```

`packages/api/tsconfig.json`：

```json
{ "extends": "../../tsconfig.base.json", "include": ["src"] }
```

- [ ] **Step 2: 先写失败测试**

`packages/api/src/__tests__/catalog.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { sha256Hex } from "@nexttimeplayer/shared";
import { createApiApp } from "../catalog";

const channelDoc = JSON.stringify({
  datasetId: "fddm",
  documentType: "channel",
  manifest: { bytes: 10, path: "releases/5/manifest.json", sha256: "0".repeat(64) },
  protocolVersion: 3,
  releaseVersion: 5,
});
const manifestDoc = JSON.stringify({
  documentType: "manifest",
  protocolVersion: 3,
  recordSchemaVersion: 1,
  datasetId: "fddm",
  releaseVersion: 5,
  previousReleaseVersion: 4,
  sourceCommit: "1".repeat(40),
  publishedAt: "2026-12-05T23:37:37.000Z",
  summary: "test",
  stateSha256: "2".repeat(64),
  recordCount: 1,
  activeRecordCount: 1,
  snapshot: { path: "releases/5/snapshot.ndjson.gz", bytes: 3, sha256: "3".repeat(64) },
  deltas: [],
  media: { fileCount: 0, totalBytes: 0 },
});
const snapshotBytes = new Uint8Array([1, 2, 3]);

function makeFetch(handlers: Record<string, () => Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [suffix, handler] of Object.entries(handlers)) {
      if (url.endsWith(suffix)) return handler();
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

describe("catalog mirror", () => {
  it("serves the channel document with CORS", async () => {
    const app = createApiApp({
      fetchUpstream: makeFetch({ "latest.json": () => new Response(channelDoc) }),
    });
    const res = await app.request("/api/catalog/latest");
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(((await res.json()) as { releaseVersion: number }).releaseVersion).toBe(5);
  });

  it("serves the manifest document", async () => {
    const app = createApiApp({
      fetchUpstream: makeFetch({ "manifest.json": () => new Response(manifestDoc) }),
    });
    const res = await app.request("/api/catalog/manifest");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { recordCount: number }).recordCount).toBe(1);
  });

  it("verifies the sha256 query for snapshot downloads", async () => {
    const goodSha = await sha256Hex(snapshotBytes);
    const app = createApiApp({
      fetchUpstream: makeFetch({ "snapshot.ndjson.gz": () => new Response(snapshotBytes) }),
    });
    const ok = await app.request(`/api/catalog/snapshot?sha256=${goodSha}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toContain("immutable");

    const bad = await app.request(`/api/catalog/snapshot?sha256=${"f".repeat(64)}`);
    expect(bad.status).toBe(503);
    expect(((await bad.json()) as { error: string }).error).toBe("checksum_mismatch");
  });

  it("maps upstream failures to 502", async () => {
    const app = createApiApp({ fetchUpstream: makeFetch({}) });
    const res = await app.request("/api/catalog/snapshot");
    expect(res.status).toBe(502);
  });

  it("rejects malformed query parameters", async () => {
    const app = createApiApp({ fetchUpstream: makeFetch({}) });
    expect((await app.request("/api/catalog/snapshot?sha256=xyz")).status).toBe(400);
    expect((await app.request("/api/catalog/delta?from=0")).status).toBe(400);
  });

  it("maps non-JSON upstream bodies to 502", async () => {
    const app = createApiApp({
      fetchUpstream: makeFetch({
        "latest.json": () => new Response("not json"),
        "manifest.json": () => new Response("not json"),
      }),
    });
    const latest = await app.request("/api/catalog/latest");
    expect(latest.status).toBe(502);
    expect(((await latest.json()) as { error: string }).error).toBe("invalid_channel");
    const manifest = await app.request("/api/catalog/manifest");
    expect(manifest.status).toBe(502);
    expect(((await manifest.json()) as { error: string }).error).toBe("invalid_manifest");
  });
});
```

- [ ] **Step 3: 安装并运行测试，确认失败**

```bash
cd "/Users/chenbin/Documents/个人项目/NextTimePlayer"
pnpm install
pnpm --filter @nexttimeplayer/api test
```

预期：FAIL，报 `Cannot find module '../catalog'`。

- [ ] **Step 4: 实现镜像路由**

`packages/api/src/catalog.ts`：

```ts
import {
  channelSchema,
  manifestSchema,
  RELEASE_ASSET_BASE,
  RELEASE_LATEST_URL,
  sha256Hex,
} from "@nexttimeplayer/shared";
import { Hono } from "hono";

export interface ApiDeps {
  fetchUpstream?: typeof fetch;
}

const SHA_RE = /^[0-9a-f]{64}$/;

function contentTypeOf(url: string): string {
  return url.endsWith(".json") ? "application/json; charset=utf-8" : "application/gzip";
}

async function getEdgeCache(): Promise<Cache | null> {
  try {
    if (typeof caches !== "undefined" && "default" in caches) return caches.default;
    return null;
  } catch {
    return null;
  }
}

async function serveAsset(
  fetchUpstream: typeof fetch,
  url: string,
  expectedSha256: string | null,
  immutable: boolean,
  waitUntil: (p: Promise<unknown>) => void,
): Promise<Response> {
  const cache = await getEdgeCache();
  const cacheKey = new Request(
    `https://ntp-mirror.internal/${encodeURIComponent(url)}?sha256=${expectedSha256 ?? "none"}`,
  );
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return new Response(hit.body, hit);
  }
  let upstream: Response;
  try {
    upstream = await fetchUpstream(url, {
      headers: { "User-Agent": "NextTimePlayer-CatalogMirror" },
      redirect: "follow",
    });
  } catch {
    return Response.json({ error: "upstream_unreachable" }, { status: 502 });
  }
  if (!upstream.ok) {
    return Response.json({ error: "upstream_unavailable", upstreamStatus: upstream.status }, { status: 502 });
  }
  const bytes = new Uint8Array(await upstream.arrayBuffer());
  if (expectedSha256 !== null && (await sha256Hex(bytes)) !== expectedSha256) {
    return Response.json({ error: "checksum_mismatch" }, { status: 503 });
  }
  const response = new Response(bytes, {
    headers: {
      "Content-Type": contentTypeOf(url),
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=60",
    },
  });
  if (cache) waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

export function createApiApp(deps: ApiDeps = {}): Hono {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const app = new Hono();

  app.use("/api/*", async (c, next) => {
    await next();
    c.res.headers.set("Access-Control-Allow-Origin", "*");
  });

  const waitUntilFor = (c: { executionCtx?: { waitUntil?: (p: Promise<unknown>) => void } }) =>
    (p: Promise<unknown>) => {
      try {
        c.executionCtx?.waitUntil?.(p);
      } catch {
        void p;
      }
    };

  app.get("/api/catalog/latest", async (c) => {
    const response = await serveAsset(fetchUpstream, RELEASE_LATEST_URL, null, false, waitUntilFor(c));
    if (!response.ok) return response;
    let valid: boolean;
    try {
      valid = channelSchema.safeParse(await response.clone().json()).success;
    } catch {
      valid = false;
    }
    if (!valid) return Response.json({ error: "invalid_channel" }, { status: 502 });
    return response;
  });

  app.get("/api/catalog/manifest", async (c) => {
    const response = await serveAsset(fetchUpstream, `${RELEASE_ASSET_BASE}manifest.json`, null, false, waitUntilFor(c));
    if (!response.ok) return response;
    let valid: boolean;
    try {
      valid = manifestSchema.safeParse(await response.clone().json()).success;
    } catch {
      valid = false;
    }
    if (!valid) return Response.json({ error: "invalid_manifest" }, { status: 502 });
    return response;
  });

  app.get("/api/catalog/snapshot", async (c) => {
    const sha = c.req.query("sha256") ?? null;
    if (sha !== null && !SHA_RE.test(sha)) return Response.json({ error: "invalid_sha256" }, { status: 400 });
    return serveAsset(fetchUpstream, `${RELEASE_ASSET_BASE}snapshot.ndjson.gz`, sha, sha !== null, waitUntilFor(c));
  });

  app.get("/api/catalog/delta", async (c) => {
    const from = Number(c.req.query("from"));
    if (!Number.isInteger(from) || from < 1) return Response.json({ error: "invalid_from" }, { status: 400 });
    const sha = c.req.query("sha256") ?? null;
    if (sha !== null && !SHA_RE.test(sha)) return Response.json({ error: "invalid_sha256" }, { status: 400 });
    return serveAsset(fetchUpstream, `${RELEASE_ASSET_BASE}delta-from-${from}.ndjson.gz`, sha, sha !== null, waitUntilFor(c));
  });

  app.notFound(() => Response.json({ error: "not_found" }, { status: 404 }));
  app.onError(() => Response.json({ error: "internal" }, { status: 500 }));
  return app;
}
```

`packages/api/src/index.ts`：

```ts
export * from "./catalog";
```

- [ ] **Step 5: 运行测试确认通过**

```bash
pnpm --filter @nexttimeplayer/api test       # 期望 5 passed
pnpm --filter @nexttimeplayer/api typecheck
```

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat: catalog 镜像 API（channel/manifest/snapshot/delta，sha256 校验与边缘缓存）"
```

---

### Task 4: apps/web 脚手架（Vite/React/Tailwind/Pages Functions/API client）

**Files:**
- Create: `apps/web/package.json`、`tsconfig.json`、`vite.config.ts`、`vitest.config.ts`、`wrangler.toml`、`index.html`
- Create: `apps/web/functions/types.d.ts`、`apps/web/functions/api/[[path]].ts`
- Create: `apps/web/src/main.tsx`、`src/index.css`、`src/app/App.tsx`（占位页 + `AppRoutes`）、`src/lib/api.ts`
- Test: `apps/web/src/__tests__/setup.ts`、`app.smoke.test.tsx`

**Interfaces:**
- Consumes: `@nexttimeplayer/api` 的 `createApiApp`；`@nexttimeplayer/shared` 的 schema 与类型
- Produces:
  - `catalogApi.latest(): Promise<ReleaseChannel>`
  - `catalogApi.manifest(): Promise<{ bytes: Uint8Array; manifest: ReleaseManifest }>`
  - `catalogApi.snapshot(sha256: string): Promise<Uint8Array>`
  - `catalogApi.delta(fromVersion: number, sha256: string): Promise<Uint8Array>`
  - `AppRoutes`（供 MemoryRouter 测试；Task 7 替换为真实页面）

- [ ] **Step 1: 包清单与配置**

`apps/web/package.json`：

```json
{
  "name": "web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "dev:api": "wrangler pages dev --port 8788 --ip 127.0.0.1",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@nexttimeplayer/api": "workspace:*",
    "@nexttimeplayer/shared": "workspace:*",
    "@nexttimeplayer/sync": "workspace:*",
    "dexie": "^4.0.11",
    "fuse.js": "^7.1.0",
    "react": "^19.1.0",
    "react-dom": "^19.1.0",
    "react-router": "^7.6.0",
    "zod": "^4.0.0",
    "zustand": "^5.0.5"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.1.8",
    "@testing-library/jest-dom": "^6.6.3",
    "@testing-library/react": "^16.3.0",
    "@testing-library/user-event": "^14.6.1",
    "@types/react": "^19.1.0",
    "@types/react-dom": "^19.1.0",
    "@vitejs/plugin-react": "^4.6.0",
    "fake-indexeddb": "^6.0.1",
    "jsdom": "^26.1.0",
    "tailwindcss": "^4.1.8",
    "vite": "^7.0.0",
    "wrangler": "^4.20.0"
  }
}
```

`apps/web/tsconfig.json`：

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx",
    "types": ["vite/client"],
    "lib": ["ES2022", "DOM", "DOM.Iterable"]
  },
  "include": ["src", "functions", "vite.config.ts", "vitest.config.ts"]
}
```

`apps/web/vite.config.ts`：

```ts
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8788",
    },
  },
});
```

`apps/web/vitest.config.ts`：

```ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: ["src/__tests__/setup.ts"],
  },
});
```

`apps/web/wrangler.toml`：

```toml
name = "nexttimeplayer-pwa"
pages_build_output_dir = "./dist"
compatibility_date = "2026-01-01"
```

`apps/web/index.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>NextTimePlayer · 房东的猫现场</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

- [ ] **Step 2: 先写失败测试**

`apps/web/src/__tests__/setup.ts`：

```ts
import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
```

`apps/web/src/__tests__/app.smoke.test.tsx`：

```tsx
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AppRoutes } from "../app/App";

describe("app shell", () => {
  it("renders navigation and the home placeholder", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "NextTimePlayer" })).toBeInTheDocument();
    expect(screen.getByText("首页")).toBeInTheDocument();
  });
});
```

- [ ] **Step 3: 安装并运行测试，确认失败**

```bash
cd "/Users/chenbin/Documents/个人项目/NextTimePlayer"
pnpm install
pnpm --filter web test
```

预期：FAIL，报 `Cannot find module '../app/App'`（或 `src/app/App.tsx` 不存在）。

- [ ] **Step 4: 实现脚手架**

`apps/web/functions/types.d.ts`：

```ts
type PagesFunction = (context: {
  request: Request;
  env: unknown;
  next: () => Promise<Response>;
  waitUntil: (promise: Promise<unknown>) => void;
}) => Response | Promise<Response>;
```

`apps/web/functions/api/[[path]].ts`：

```ts
import { createApiApp } from "@nexttimeplayer/api";

const app = createApiApp();

// 必须显式传入 executionCtx：Hono 的 c.executionCtx 在缺失时会抛错，
// 导致边缘缓存回填的 waitUntil 静默丢失（响应返回后写入被运行时取消）。
export const onRequest: PagesFunction = (context) =>
  app.fetch(context.request, {}, {
    waitUntil: (promise) => context.waitUntil(promise),
    passThroughOnException: () => {},
    props: {},
  });
```

`apps/web/src/lib/api.ts`：

```ts
import {
  channelSchema,
  manifestSchema,
  type ReleaseChannel,
  type ReleaseManifest,
} from "@nexttimeplayer/shared";

async function fetchBytes(path: string): Promise<Uint8Array> {
  const res = await fetch(path, { headers: { Accept: "*/*" } });
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export const catalogApi = {
  async latest(): Promise<ReleaseChannel> {
    const res = await fetch("/api/catalog/latest", { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`latest -> HTTP ${res.status}`);
    return channelSchema.parse(await res.json());
  },

  async manifest(): Promise<{ bytes: Uint8Array; manifest: ReleaseManifest }> {
    const bytes = await fetchBytes("/api/catalog/manifest");
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    return { bytes, manifest };
  },

  snapshot(sha256: string): Promise<Uint8Array> {
    return fetchBytes(`/api/catalog/snapshot?sha256=${sha256}`);
  },

  delta(fromVersion: number, sha256: string): Promise<Uint8Array> {
    return fetchBytes(`/api/catalog/delta?from=${fromVersion}&sha256=${sha256}`);
  },
};
```

`apps/web/src/index.css`：

```css
@import "tailwindcss";

@theme inline {
  --color-bg: var(--ntp-bg);
  --color-surface: var(--ntp-surface);
  --color-ink: var(--ntp-ink);
  --color-ink-2: var(--ntp-ink-2);
  --color-accent: var(--ntp-accent);
  --color-line: var(--ntp-line);
  --font-serif-cn: "Songti SC", "STSong", "Noto Serif CJK SC", "SimSun", serif;
}

:root {
  --ntp-bg: #faf8f5;
  --ntp-surface: #ffffff;
  --ntp-ink: #1c1917;
  --ntp-ink-2: #57534e;
  --ntp-accent: #d97706;
  --ntp-line: #e7e5e4;
}

@media (prefers-color-scheme: dark) {
  :root {
    --ntp-bg: #0b0b0f;
    --ntp-surface: #16161c;
    --ntp-ink: #f5f5f4;
    --ntp-ink-2: #a8a29e;
    --ntp-accent: #f59e0b;
    --ntp-line: #26262e;
  }
}

body {
  @apply bg-bg text-ink;
  font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
}
```

`apps/web/src/app/App.tsx`（占位版，Task 7 替换）：

```tsx
import { Link, Route, Routes } from "react-router";

const Placeholder = ({ title }: { title: string }) => (
  <main className="mx-auto max-w-3xl p-6">
    <h1 className="text-2xl font-bold">{title}</h1>
    <p className="mt-2 text-ink-2">建设中…</p>
  </main>
);

export function AppRoutes() {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <nav className="mx-auto flex max-w-3xl items-center gap-4 p-4">
          <Link to="/" className="font-serif-cn text-lg font-bold">
            NextTimePlayer
          </Link>
        </nav>
      </header>
      <Routes>
        <Route path="/" element={<Placeholder title="首页" />} />
        <Route path="/events" element={<Placeholder title="演出时间轴" />} />
        <Route path="/events/:id" element={<Placeholder title="演出详情" />} />
        <Route path="/settings" element={<Placeholder title="设置" />} />
      </Routes>
    </div>
  );
}
```

`apps/web/src/main.tsx`：

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { AppRoutes } from "./app/App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </StrictMode>,
);
```

（占位阶段 `App` 组件尚不存在；Task 7 补齐 `App` 导出。`main.tsx` 直接组合 `BrowserRouter`，Task 7 不改此文件。）

- [ ] **Step 5: 运行测试与构建确认通过**

```bash
pnpm --filter web test        # 期望 1 passed
pnpm --filter web build       # 期望 tsc 通过并产出 apps/web/dist
```

手动验证（推荐）：终端 A `pnpm dev:api`（首次会下载 wrangler），终端 B `pnpm dev`，浏览器打开 `http://localhost:5173/api/catalog/latest` 应返回真实 channel JSON。

- [ ] **Step 6: 提交**

```bash
git add -A
git commit -m "feat: web 脚手架（Vite/React/Tailwind 双主题变量、路由壳、Pages Functions 适配、catalogApi 客户端）"
```

---

### Task 5: Dexie 数据层 + 目录 store

**Files:**
- Create: `apps/web/src/lib/db.ts`
- Create: `apps/web/src/lib/format.ts`、`src/lib/search.ts`
- Create: `apps/web/src/lib/sync.ts`（占位实现，Task 6 替换）
- Create: `apps/web/src/lib/catalogStore.ts`
- Test: `apps/web/src/__tests__/db.test.ts`、`catalogStore.test.ts`

**Interfaces:**
- Consumes: `@nexttimeplayer/shared` 的 `PublicRecord`、`EventRecord`
- Produces:
  - `db`（Dexie 实例，表：`records`/`staging`/`syncMeta`/`settings`/`audioCache`/`lyricsCache`/`contributions`）、`NtpDB`、`DEFAULT_SYNC_META`、`getSyncMeta()`、类型 `SyncMeta`、`SettingRow`
  - `useCatalogStore`（Zustand）：`{ready, events, sync, load(), checkUpdates(force?)}`，`sync: {releaseVersion, lastSyncedAt, error, running}`
  - `getSearchIndex()`、`buildSearchIndex(events)`、`searchEvents(fuse, q, limit?)`
  - `performanceTypeLabel(t)`、`setlistStatusLabel(s)`、`formatEventDate(date)`、`yearOf(date)`
  - 占位 `syncNow(opts): Promise<SyncOutcome>`、`SyncOutcome` 类型（Task 6 替换实现）

- [ ] **Step 1: 先写失败测试**

`apps/web/src/__tests__/db.test.ts`：

```ts
import type { PublicRecord } from "@nexttimeplayer/shared";
import { describe, expect, it } from "vitest";
import { NtpDB } from "../lib/db";

let counter = 0;
const makeDb = () => new NtpDB(`test-${counter++}`);

function eventRecord(id: string, title: string, date: string): PublicRecord {
  return {
    schemaVersion: 1,
    id,
    kind: "event",
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title,
      date,
      artistIds: [],
      performanceType: "concert",
      originalType: "巡演",
      status: "unknown",
      time: { date },
      location: { mode: "physical", city: "北京", region: "北京", venue: "MAO", address: "北京" },
      setlistStatus: "partial",
      setlist: [
        {
          id: "49307814-94f9-5696-b157-decd1cfc3a2e",
          position: 1,
          section: "main",
          parts: [{ title: "云烟成雨" }],
        },
      ],
      links: [],
    },
  };
}

describe("NtpDB", () => {
  it("stores and queries records by kind", async () => {
    const d = makeDb();
    await d.records.bulkPut([
      eventRecord("11111111-1111-4111-8111-111111111111", "演出一", "2023-05-01"),
      eventRecord("22222222-2222-4222-8222-222222222222", "演出二", "2024-06-02"),
    ]);
    const events = await d.records.where("kind").equals("event").toArray();
    expect(events).toHaveLength(2);
    await d.delete();
  });

  it("stores sync metadata in a singleton row", async () => {
    const d = makeDb();
    await d.syncMeta.put({
      id: 1,
      datasetId: "fddm",
      releaseVersion: 5,
      stateSha256: "a".repeat(64),
      lastCheckedAt: 1,
      lastSyncedAt: 2,
      lastError: null,
    });
    expect((await d.syncMeta.get(1))?.releaseVersion).toBe(5);
    await d.delete();
  });
});
```

`apps/web/src/__tests__/catalogStore.test.ts`：

```ts
import type { PublicRecord } from "@nexttimeplayer/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCatalogStore } from "../lib/catalogStore";
import { db } from "../lib/db";
import { formatEventDate, performanceTypeLabel } from "../lib/format";
import { buildSearchIndex, searchEvents } from "../lib/search";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

const events = [
  {
    schemaVersion: 1,
    id: "11111111-1111-4111-8111-111111111111",
    kind: "event",
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title: "房东的猫 北京站",
      time: { date: "2024-06-02" },
      location: { city: "北京", region: "北京", venue: "MAO Livehouse", mode: "physical", address: null },
      performanceType: "concert",
      originalType: "巡演",
      status: "unknown",
      setlistStatus: "partial",
      artistIds: [],
      setlist: [
        {
          id: "49307814-94f9-5696-b157-decd1cfc3a2e",
          position: 1,
          section: "main",
          parts: [{ title: "云烟成雨" }],
        },
      ],
      links: [],
    },
  },
  {
    schemaVersion: 1,
    id: "22222222-2222-4222-8222-222222222222",
    kind: "event",
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title: "草莓音乐节",
      time: { date: "2023-05-01" },
      location: { city: "上海", region: "上海", venue: "世博公园", mode: "physical", address: null },
      performanceType: "festival",
      originalType: "音乐节",
      status: "unknown",
      setlistStatus: "unknown",
      artistIds: [],
      setlist: [],
      links: [],
    },
  },
] as unknown as PublicRecord[];

beforeEach(async () => {
  await db.records.clear();
  await db.syncMeta.clear();
  await db.staging.clear();
});

describe("catalogStore", () => {
  it("skips event rows whose data fails schema validation", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const valid = events[0]!;
    const broken = {
      schemaVersion: 1,
      id: "44444444-4444-4444-8444-444444444444",
      kind: "event",
      revision: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      sources: [],
      data: { title: "坏数据" },
    } as unknown as PublicRecord;
    await db.records.bulkPut([valid, broken]);
    await useCatalogStore.getState().load();
    const loaded = useCatalogStore.getState().events;
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.id).toBe(valid.id);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    await db.records.clear();
    await db.syncMeta.clear();
  });
});

describe("search", () => {
  it("finds events by song title inside the setlist", () => {
    const fuse = buildSearchIndex(events as never);
    expect(searchEvents(fuse, "云烟成雨")[0]?.id).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("finds events by venue", () => {
    const fuse = buildSearchIndex(events as never);
    expect(searchEvents(fuse, "MAO")[0]?.id).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("returns empty for blank queries", () => {
    const fuse = buildSearchIndex(events as never);
    expect(searchEvents(fuse, "  ")).toEqual([]);
  });
});

describe("format", () => {
  it("formats dates as-is", () => {
    expect(formatEventDate("2022-07-29")).toBe("2022.07.29");
    expect(formatEventDate("2022-07")).toBe("2022.07");
    expect(formatEventDate(null)).toBe("日期未知");
  });

  it("labels performance types", () => {
    expect(performanceTypeLabel("festival")).toBe("音乐节");
    expect(performanceTypeLabel("custom_type")).toBe("custom_type");
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

```bash
cd "/Users/chenbin/Documents/个人项目/NextTimePlayer"
pnpm --filter web test
```

预期：FAIL，报 `Cannot find module '../lib/db'`。

- [ ] **Step 3: 实现数据层**

`apps/web/src/lib/db.ts`：

```ts
import type { PublicRecord } from "@nexttimeplayer/shared";
import Dexie, { type EntityTable } from "dexie";

export interface SyncMeta {
  id: 1;
  datasetId: string;
  releaseVersion: number | null;
  stateSha256: string | null;
  lastCheckedAt: number | null;
  lastSyncedAt: number | null;
  lastError: string | null;
}

export interface SettingRow {
  id: 1;
  theme: "system" | "light" | "dark";
  biliCookie: string | null;
  audioQuality: "high" | "low";
  autoCacheOnWifi: boolean;
  wakeLock: boolean;
}

export interface AudioCacheMeta {
  key: string;
  bvid: string;
  cid: string;
  title: string;
  eventId: string;
  bytes: number;
  cachedAt: number;
}

export interface LyricsCacheRow {
  key: string;
  bvid: string;
  cid: string;
  lan: string;
  body: Array<{ from: number; to: number; content: string }>;
  fetchedAt: number;
}

export interface ContributionRow {
  id?: number;
  recordId: string;
  branch: string;
  prUrl: string;
  prNumber: number;
  status: string;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_SYNC_META: SyncMeta = {
  id: 1,
  datasetId: "fddm",
  releaseVersion: null,
  stateSha256: null,
  lastCheckedAt: null,
  lastSyncedAt: null,
  lastError: null,
};

export class NtpDB extends Dexie {
  records!: EntityTable<PublicRecord, "id">;
  staging!: EntityTable<PublicRecord, "id">;
  syncMeta!: EntityTable<SyncMeta, "id">;
  settings!: EntityTable<SettingRow, "id">;
  audioCache!: EntityTable<AudioCacheMeta, "key">;
  lyricsCache!: EntityTable<LyricsCacheRow, "key">;
  contributions!: EntityTable<ContributionRow, "id">;

  constructor(name = "nexttimeplayer") {
    super(name);
    this.version(1).stores({
      records: "id, kind",
      staging: "id",
      syncMeta: "id",
      settings: "id",
      audioCache: "key, eventId",
      lyricsCache: "key",
      contributions: "++id, recordId",
    });
  }
}

export const db = new NtpDB();

export async function getSyncMeta(): Promise<SyncMeta> {
  return (await db.syncMeta.get(1)) ?? DEFAULT_SYNC_META;
}
```

`apps/web/src/lib/format.ts`：

```ts
const PERFORMANCE_TYPE_LABELS: Record<string, string> = {
  festival: "音乐节",
  commercial_gala: "商业晚会",
  concert: "专场",
};

const SETLIST_STATUS_LABELS: Record<string, string> = {
  partial: "部分曲目",
  unknown: "未知",
  complete: "完整",
};

export const performanceTypeLabel = (t: string): string => PERFORMANCE_TYPE_LABELS[t] ?? t;
export const setlistStatusLabel = (s: string): string => SETLIST_STATUS_LABELS[s] ?? s;

export function formatEventDate(date: string | null): string {
  if (!date) return "日期未知";
  const [y, m, d] = date.split("-");
  if (!m) return y ?? date;
  if (!d) return `${y}.${m}`;
  return `${y}.${m}.${d}`;
}

export function yearOf(date: string | null): string {
  return date?.slice(0, 4) ?? "未知";
}
```

`apps/web/src/lib/search.ts`：

```ts
import type { EventRecord } from "@nexttimeplayer/shared";
import Fuse from "fuse.js";

export function buildSearchIndex(events: EventRecord[]): Fuse<EventRecord> {
  return new Fuse(events, {
    threshold: 0.35,
    keys: [
      { name: "data.title", weight: 3 },
      { name: "data.setlist.parts.title", weight: 2 },
      { name: "data.location.venue", weight: 1.5 },
      { name: "data.location.city", weight: 1.5 },
      { name: "data.location.region", weight: 1 },
      { name: "data.originalType", weight: 1 },
    ],
  });
}

export function searchEvents(fuse: Fuse<EventRecord>, query: string, limit = 30): EventRecord[] {
  const q = query.trim();
  if (q.length === 0) return [];
  return fuse.search(q, { limit }).map((hit) => hit.item);
}
```

`apps/web/src/lib/sync.ts`（**占位，Task 6 整体替换**）：

```ts
export interface SyncOutcome {
  status: "up-to-date" | "updated" | "error" | "throttled";
  releaseVersion: number | null;
  error?: string;
}

export async function syncNow(_opts: { force?: boolean } = {}): Promise<SyncOutcome> {
  return { status: "throttled", releaseVersion: null };
}
```

`apps/web/src/lib/catalogStore.ts`：

```ts
import { eventRecordSchema, type EventRecord } from "@nexttimeplayer/shared";
import type Fuse from "fuse.js";
import { create } from "zustand";
import { DEFAULT_SYNC_META, db, getSyncMeta } from "./db";
import { buildSearchIndex } from "./search";
import { syncNow, type SyncOutcome } from "./sync";

interface SyncView {
  releaseVersion: number | null;
  lastSyncedAt: number | null;
  error: string | null;
  running: boolean;
}

interface CatalogState {
  ready: boolean;
  events: EventRecord[];
  sync: SyncView;
  load: () => Promise<void>;
  checkUpdates: (force?: boolean) => Promise<void>;
}

let searchIndex: Fuse<EventRecord> | null = null;

export function getSearchIndex(): Fuse<EventRecord> | null {
  return searchIndex;
}

async function loadEventsFromDb(): Promise<EventRecord[]> {
  const rows = await db.records.where("kind").equals("event").toArray();
  const events: EventRecord[] = [];
  for (const row of rows) {
    const parsed = eventRecordSchema.safeParse(row);
    if (parsed.success) events.push(parsed.data);
    else console.warn(`跳过非法演出记录 ${row.id}：${parsed.error.issues[0]?.message ?? "schema 校验失败"}`);
  }
  events.sort((a, b) => (b.data.time.date ?? "").localeCompare(a.data.time.date ?? ""));
  searchIndex = buildSearchIndex(events);
  return events;
}

export const useCatalogStore = create<CatalogState>((set, get) => ({
  ready: false,
  events: [],
  sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },

  async load() {
    const meta = await getSyncMeta().catch(() => DEFAULT_SYNC_META);
    let events: EventRecord[] = [];
    try {
      events = await loadEventsFromDb();
    } catch (error) {
      console.error("读取本地资料库失败", error);
    }
    set({
      events,
      ready: true,
      sync: {
        releaseVersion: meta.releaseVersion,
        lastSyncedAt: meta.lastSyncedAt,
        error: meta.lastError,
        running: false,
      },
    });
    if (events.length === 0) await get().checkUpdates(true);
    else await get().checkUpdates(false);
  },

  async checkUpdates(force = false) {
    set((state) => ({ sync: { ...state.sync, running: true } }));
    let outcome: SyncOutcome;
    try {
      outcome = await syncNow({ force });
    } catch (error) {
      outcome = { status: "error", releaseVersion: null, error: error instanceof Error ? error.message : String(error) };
    }
    try {
      const meta = await getSyncMeta();
      if (outcome.status === "updated") {
        set({ events: await loadEventsFromDb() });
      }
      set({
        sync: {
          releaseVersion: meta.releaseVersion,
          lastSyncedAt: meta.lastSyncedAt,
          error: outcome.status === "error" ? (outcome.error ?? "同步失败") : null,
          running: false,
        },
      });
    } catch (error) {
      set((state) => ({
        sync: { ...state.sync, running: false, error: error instanceof Error ? error.message : String(error) },
      }));
    }
  },
}));
```

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter web test        # 期望 app.smoke + db + catalogStore 全绿
pnpm --filter web typecheck
```

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat: Dexie 数据层与目录 store（搜索索引、标签格式化、单测）"
```

---

### Task 6: 同步编排（校验链 + 暂存切换 + 节流 + 集成测试）

**Files:**
- Modify: `apps/web/src/lib/sync.ts`（整体替换占位实现）
- Test: `apps/web/src/__tests__/sync.integration.test.ts`

**Interfaces:**
- Consumes: `catalogApi`、`db`、`getSyncMeta`、`@nexttimeplayer/sync` 全部导出、`@nexttimeplayer/shared` 常量
- Produces: `syncNow(opts?: {force?: boolean}): Promise<SyncOutcome>`（签名与 Task 5 占位一致）

- [ ] **Step 1: 先写失败测试**

`apps/web/src/__tests__/sync.integration.test.ts`：

```ts
import { sha256Hex, type PublicRecord } from "@nexttimeplayer/shared";
import { stateHash } from "@nexttimeplayer/sync";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogApi } from "../lib/api";
import { db } from "../lib/db";

const encoder = new TextEncoder();

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function rec(id: string, revision: number): PublicRecord {
  return {
    schemaVersion: 1,
    id,
    kind: "event",
    revision,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title: `演出 ${revision}`,
      artistIds: [],
      performanceType: "concert",
      originalType: "巡演",
      status: "unknown",
      time: { date: "2024-01-01" },
      location: { mode: "physical", city: "北京", region: "北京", venue: "MAO", address: null },
      setlistStatus: "unknown",
      setlist: [],
      links: [],
    },
  };
}

const idA = "11111111-1111-4111-8111-111111111111";
const idB = "22222222-2222-4222-8222-222222222222";
const idC = "33333333-3333-4333-8333-333333333333";

interface FakeRelease {
  channel: unknown;
  manifest: unknown;
  manifestBytes: Uint8Array;
  snapshotGz: Uint8Array;
  deltas: Record<number, Uint8Array>;
}

async function buildRelease(
  version: number,
  records: PublicRecord[],
  previous?: { version: number; records: PublicRecord[] },
): Promise<FakeRelease> {
  const ndjson = records.map((r) => JSON.stringify(r)).join("\n") + "\n";
  const snapshotGz = await gzip(ndjson);
  const sha = await stateHash(records);
  const deltas: Record<number, Uint8Array> = {};
  const deltaDescs: unknown[] = [];
  if (previous) {
    const changed = records.filter((r) => {
      const old = previous.records.find((p) => p.id === r.id);
      return !old || old.revision !== r.revision;
    });
    const deltaGz = await gzip(changed.map((r) => JSON.stringify(r)).join("\n") + "\n");
    deltas[previous.version] = deltaGz;
    deltaDescs.push({
      fromVersion: previous.version,
      fromStateSha256: await stateHash(previous.records),
      changedRecordCount: changed.length,
      file: { path: "x", bytes: deltaGz.byteLength, sha256: await sha256Hex(deltaGz) },
    });
  }
  const manifest = {
    documentType: "manifest",
    protocolVersion: 3,
    recordSchemaVersion: 1,
    datasetId: "fddm",
    releaseVersion: version,
    previousReleaseVersion: previous?.version ?? null,
    sourceCommit: "1".repeat(40),
    publishedAt: "2026-12-05T00:00:00.000Z",
    summary: "test release",
    stateSha256: sha,
    recordCount: records.length,
    activeRecordCount: records.length,
    snapshot: {
      path: "x",
      bytes: snapshotGz.byteLength,
      sha256: await sha256Hex(snapshotGz),
      uncompressedBytes: encoder.encode(ndjson).byteLength,
    },
    deltas: deltaDescs,
    media: { fileCount: 0, totalBytes: 0 },
  };
  const manifestBytes = encoder.encode(JSON.stringify(manifest));
  const channel = {
    datasetId: "fddm",
    documentType: "channel",
    manifest: { path: "x", bytes: manifestBytes.byteLength, sha256: await sha256Hex(manifestBytes) },
    protocolVersion: 3,
    releaseVersion: version,
  };
  return { channel, manifest, manifestBytes, snapshotGz, deltas };
}

const state = { release: null as FakeRelease | null };

vi.mock("../lib/api", () => ({
  catalogApi: {
    latest: vi.fn(async () => state.release!.channel),
    manifest: vi.fn(async () => ({ bytes: state.release!.manifestBytes, manifest: state.release!.manifest })),
    snapshot: vi.fn(async () => state.release!.snapshotGz!),
    delta: vi.fn(async (from: number) => state.release!.deltas[from]!),
  },
}));

const { syncNow } = await import("../lib/sync");

beforeEach(async () => {
  await db.records.clear();
  await db.staging.clear();
  await db.syncMeta.clear();
});

describe("syncNow", () => {
  it("applies a fresh snapshot into records", async () => {
    state.release = await buildRelease(1, [rec(idA, 1), rec(idB, 1)]);
    const outcome = await syncNow({ force: true });
    expect(outcome.status).toBe("updated");
    expect(await db.records.count()).toBe(2);
    const meta = await db.syncMeta.get(1);
    expect(meta?.releaseVersion).toBe(1);
  });

  it("throttles within 30 minutes unless forced", async () => {
    state.release = await buildRelease(1, [rec(idA, 1)]);
    await syncNow({ force: true });
    const second = await syncNow();
    expect(second.status).toBe("throttled");
  });

  it("applies a delta when base version and hash match", async () => {
    const v1Records = [rec(idA, 1), rec(idB, 1)];
    state.release = await buildRelease(1, v1Records);
    await syncNow({ force: true });

    const v2Records = [rec(idA, 1), rec(idB, 2)];
    state.release = await buildRelease(2, v2Records, { version: 1, records: v1Records });
    const outcome = await syncNow({ force: true });
    expect(outcome.status).toBe("updated");
    expect(outcome.releaseVersion).toBe(2);
    expect((await db.records.get(idB))?.revision).toBe(2);
  });

  it("keeps old data when the download fails verification", async () => {
    const v1Records = [rec(idA, 1)];
    state.release = await buildRelease(1, v1Records);
    await syncNow({ force: true });

    const v2 = await buildRelease(2, [rec(idA, 2), rec(idB, 1)]);
    v2.snapshotGz = new Uint8Array([0, 1, 2, 3, 4]);
    state.release = v2;
    const outcome = await syncNow({ force: true });
    expect(outcome.status).toBe("error");
    expect(await db.records.count()).toBe(1);
    expect((await db.records.get(idA))?.revision).toBe(1);
    expect((await db.syncMeta.get(1))?.lastError).toContain("size mismatch");
  });

  it("reports up-to-date without downloading when versions match", async () => {
    state.release = await buildRelease(1, [rec(idA, 1)]);
    await syncNow({ force: true });
    vi.mocked(catalogApi.latest).mockClear();
    vi.mocked(catalogApi.manifest).mockClear();
    const again = await syncNow({ force: true });
    expect(again.status).toBe("up-to-date");
    expect(catalogApi.latest).toHaveBeenCalledTimes(1);
    expect(catalogApi.manifest).not.toHaveBeenCalled();
  });

  it("self-heals a corrupted local base via snapshot fallback", async () => {
    const v1Records = [rec(idA, 1), rec(idB, 1), rec(idC, 1)];
    state.release = await buildRelease(1, v1Records);
    await syncNow({ force: true });

    await db.records.put(rec(idC, 99)); // 本地基座损坏，且该记录不在 v2 增量内

    const v2Records = [rec(idA, 2), rec(idB, 1), rec(idC, 1)];
    state.release = await buildRelease(2, v2Records, { version: 1, records: v1Records });
    const outcome = await syncNow({ force: true });

    expect(outcome.status).toBe("updated");
    expect(outcome.releaseVersion).toBe(2);
    expect((await db.records.get(idA))?.revision).toBe(2);
    expect((await db.records.get(idC))?.revision).toBe(1);
    expect((await db.syncMeta.get(1))?.lastError).toBeNull();
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

```bash
pnpm --filter web test src/__tests__/sync.integration.test.ts
```

预期：FAIL——占位 `syncNow` 恒返回 `throttled`，第一个用例断言 `updated` 失败。

- [ ] **Step 3: 实现 sync.ts（整体替换）**

```ts
import {
  DATASET_ID,
  SYNC_CHECK_INTERVAL_MS,
  type PublicRecord,
} from "@nexttimeplayer/shared";
import {
  assertDeltaRows,
  assertSnapshotRows,
  gunzip,
  mergeRows,
  parseNdjson,
  pickPlan,
  stateHash,
  validateRows,
  verifyBytes,
} from "@nexttimeplayer/sync";
import Dexie from "dexie";
import { catalogApi } from "./api";
import { db, getSyncMeta, type SyncMeta } from "./db";

export interface SyncOutcome {
  status: "up-to-date" | "updated" | "error" | "throttled";
  releaseVersion: number | null;
  error?: string;
}

let inFlight: Promise<SyncOutcome> | null = null;

export function syncNow(opts: { force?: boolean } = {}): Promise<SyncOutcome> {
  if (inFlight) return inFlight;
  inFlight = doSync(opts).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function applyStagedRows(
  rows: PublicRecord[],
  meta: SyncMeta,
  releaseVersion: number,
  stateSha: string,
): Promise<void> {
  await db.transaction("rw", db.staging, async () => {
    await db.staging.clear();
    await db.staging.bulkPut(rows);
  });
  await db.transaction("rw", db.records, db.staging, db.syncMeta, async () => {
    const staged = await db.staging.toArray();
    const stagedHash = await Dexie.waitFor(stateHash(staged));
    if (stagedHash !== stateSha) {
      throw new Error(`staging modified concurrently: expected ${stateSha}, got ${stagedHash}`);
    }
    await db.records.clear();
    await db.records.bulkPut(staged);
    await db.staging.clear();
    await db.syncMeta.put({
      ...meta,
      datasetId: DATASET_ID,
      releaseVersion,
      stateSha256: stateSha,
      lastSyncedAt: Date.now(),
      lastCheckedAt: Date.now(),
      lastError: null,
    });
  });
}

function decodeRows(plain: Uint8Array): PublicRecord[] {
  return validateRows(parseNdjson(new TextDecoder().decode(plain)));
}

type ManifestLike = Parameters<typeof pickPlan>[0];

async function loadSnapshotRows(manifest: ManifestLike): Promise<PublicRecord[]> {
  const gz = await catalogApi.snapshot(manifest.snapshot.sha256);
  await verifyBytes(gz, manifest.snapshot);
  const rows = decodeRows(await gunzip(gz));
  assertSnapshotRows(rows, manifest);
  return rows;
}

async function doSync({ force }: { force?: boolean }): Promise<SyncOutcome> {
  const meta = await getSyncMeta();
  const now = Date.now();
  if (!force && meta.lastCheckedAt !== null && now - meta.lastCheckedAt < SYNC_CHECK_INTERVAL_MS) {
    return { status: "throttled", releaseVersion: meta.releaseVersion };
  }
  try {
    const channel = await catalogApi.latest();
    if (meta.releaseVersion === channel.releaseVersion && meta.stateSha256 !== null) {
      await db.syncMeta.put({ ...meta, lastCheckedAt: now, lastError: null });
      return { status: "up-to-date", releaseVersion: channel.releaseVersion };
    }
    const { bytes: manifestBytes, manifest } = await catalogApi.manifest();
    await verifyBytes(manifestBytes, channel.manifest);

    const plan = pickPlan(manifest, {
      releaseVersion: meta.releaseVersion,
      stateSha256: meta.stateSha256,
    });

    if (plan.kind === "up-to-date") {
      await db.syncMeta.put({ ...meta, lastCheckedAt: now, lastError: null });
      return { status: "up-to-date", releaseVersion: manifest.releaseVersion };
    }

    let rows: PublicRecord[];
    let computed: string;
    if (plan.kind === "delta") {
      const base = await db.records.toArray();
      const gz = await catalogApi.delta(plan.delta.fromVersion, plan.delta.file.sha256);
      await verifyBytes(gz, plan.delta.file);
      const deltaRows = decodeRows(await gunzip(gz));
      assertDeltaRows(deltaRows, plan.delta);
      rows = mergeRows(base, deltaRows);
      computed = await stateHash(rows);
      if (computed !== manifest.stateSha256) {
        // 本地基座可能已损坏（并发写坏等），增量必然复现同一错配；降级全量快照自愈一次
        rows = await loadSnapshotRows(manifest);
        computed = await stateHash(rows);
      }
    } else {
      rows = await loadSnapshotRows(manifest);
      computed = await stateHash(rows);
    }
    if (computed !== manifest.stateSha256) {
      throw new Error(`state hash mismatch: expected ${manifest.stateSha256}, got ${computed}`);
    }
    await applyStagedRows(rows, meta, manifest.releaseVersion, computed);
    return { status: "updated", releaseVersion: manifest.releaseVersion };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const current = await getSyncMeta().catch(() => meta);
    await db.syncMeta.put({ ...current, lastCheckedAt: now, lastError: message });
    return { status: "error", releaseVersion: current.releaseVersion, error: message };
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

```bash
pnpm --filter web test        # 期望 sync.integration 5 用例全绿 + 既有测试不回归
pnpm --filter web typecheck
```

- [ ] **Step 5: 提交**

```bash
git add -A
git commit -m "feat: 资料库同步编排（四层校验、增量/快照、暂存原子切换、30 分钟节流）含集成测试"
```

---

### Task 7: 页面实现（首页/时间轴/详情/设置 + 同步状态）

**Files:**
- Create: `apps/web/src/components/{Shell,SearchBox,EventCard,YearTimeline,FilterBar,SetlistPanel,LinkList,EmptyState}.tsx`
- Create: `apps/web/src/routes/{HomePage,EventsPage,EventDetailPage,SettingsPage}.tsx`
- Modify: `apps/web/src/app/App.tsx`（占位页 → Shell + 真实页面；`App` 组件与 `AppRoutes` 均导出）
- Modify: `apps/web/src/main.tsx`（改用 `App`）
- Modify: `apps/web/src/__tests__/app.smoke.test.tsx`（占位页「首页」断言随真实页面替换为导航链接 + 搜索框断言；协调方裁定同步）
- Test: `apps/web/src/__tests__/pages.test.tsx`

**Interfaces:**
- Consumes: `useCatalogStore`、`getSearchIndex`、`searchEvents`、`format` 工具、`EventRecord`
- Produces: 路由 `/`、`/events`、`/events/:id`、`/settings` 的完整页面（供 M2 扩展播放入口）；`App`、`AppRoutes` 导出

- [ ] **Step 1: 先写失败测试**

`apps/web/src/__tests__/pages.test.tsx`：

```tsx
import type { PublicRecord } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { AppRoutes } from "../app/App";
import { useCatalogStore } from "../lib/catalogStore";
import { db } from "../lib/db";

const eventId = "11111111-1111-4111-8111-111111111111";

const record: PublicRecord = {
  schemaVersion: 1,
  id: eventId,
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
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: "长春" },
    setlistStatus: "partial",
    setlist: [
      {
        id: "49307814-94f9-5696-b157-decd1cfc3a2e",
        position: 1,
        section: "main",
        parts: [{ title: "秋酿" }],
      },
    ],
    links: [
      { label: "长春站全场", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/", kind: "other" },
    ],
  },
};

beforeEach(async () => {
  await db.records.clear();
  await db.syncMeta.clear();
  await db.records.put(record);
  useCatalogStore.setState({
    ready: false,
    events: [],
    sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },
  });
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("pages", () => {
  it("lists events on the timeline", async () => {
    renderAt("/events");
    expect(await screen.findByText("长春站巡演")).toBeInTheDocument();
    expect(screen.getByText("2022")).toBeInTheDocument();
  });

  it("searches by song title from home", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const input = await screen.findByLabelText("搜索演出");
    await user.type(input, "秋酿");
    expect(await screen.findByText("长春站巡演")).toBeInTheDocument();
  });

  it("renders setlist and links on the detail page", async () => {
    renderAt(`/events/${eventId}`);
    expect(await screen.findByText("秋酿")).toBeInTheDocument();
    expect(screen.getByText("长春站全场")).toBeInTheDocument();
    expect(screen.getByText("B站")).toBeInTheDocument();
  });

  it("shows the data version in settings", async () => {
    await db.syncMeta.put({
      id: 1,
      datasetId: "fddm",
      releaseVersion: 5,
      stateSha256: "a".repeat(64),
      lastCheckedAt: Date.now(),
      lastSyncedAt: Date.now(),
      lastError: null,
    });
    renderAt("/settings");
    expect(await screen.findByText(/r5/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

```bash
pnpm --filter web test src/__tests__/pages.test.tsx
```

预期：FAIL——占位页没有「搜索演出」等元素。

- [ ] **Step 3: 组件**

`apps/web/src/components/EmptyState.tsx`：

```tsx
export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface p-10 text-center">
      <p className="font-medium">{title}</p>
      {hint ? <p className="text-sm text-ink-2">{hint}</p> : null}
    </div>
  );
}
```

`apps/web/src/components/Shell.tsx`：

```tsx
import type { ReactNode } from "react";
import { Link, NavLink } from "react-router";
import { useCatalogStore } from "../lib/catalogStore";

const navClass = ({ isActive }: { isActive: boolean }) =>
  isActive ? "font-medium text-accent" : "text-ink-2";

export function Shell({ children }: { children: ReactNode }) {
  const sync = useCatalogStore((s) => s.sync);
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-surface">
        <nav className="mx-auto flex max-w-3xl items-center gap-5 p-4">
          <Link to="/" className="font-serif-cn text-lg font-bold">
            NextTimePlayer
          </Link>
          <NavLink to="/events" className={navClass}>
            全部演出
          </NavLink>
          <NavLink to="/settings" className={navClass}>
            设置
          </NavLink>
          <span className="ml-auto text-xs text-ink-2">
            {sync.running
              ? "同步中…"
              : sync.releaseVersion !== null
                ? `资料库 r${sync.releaseVersion}`
                : "未同步"}
          </span>
        </nav>
      </header>
      <div className="mx-auto max-w-3xl p-4 pb-24">{children}</div>
    </div>
  );
}
```

`apps/web/src/components/EventCard.tsx`：

```tsx
import type { EventRecord } from "@nexttimeplayer/shared";
import { Link } from "react-router";
import { formatEventDate, performanceTypeLabel } from "../lib/format";

export function EventCard({ event }: { event: EventRecord }) {
  const { data } = event;
  const place = [data.location.city, data.location.venue].filter(Boolean).join(" · ");
  return (
    <Link
      to={`/events/${event.id}`}
      className="block rounded-xl border border-line bg-surface p-4 transition-colors hover:border-accent"
    >
      <p className="text-xs text-ink-2">
        {formatEventDate(data.time.date)} · {performanceTypeLabel(data.performanceType)}
      </p>
      <h3 className="mt-1 font-serif-cn text-base font-semibold leading-snug">{data.title}</h3>
      {place ? <p className="mt-1 text-sm text-ink-2">{place}</p> : null}
    </Link>
  );
}
```

`apps/web/src/components/SearchBox.tsx`：

```tsx
export function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="搜索演出、城市、场馆、歌名…"
      className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-base outline-none placeholder:text-ink-2 focus:border-accent"
      aria-label="搜索演出"
    />
  );
}
```

`apps/web/src/components/YearTimeline.tsx`：

```tsx
import type { EventRecord } from "@nexttimeplayer/shared";
import { yearOf } from "../lib/format";
import { EventCard } from "./EventCard";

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
    <div className="space-y-8">
      {years.map((year) => (
        <section key={year}>
          <h2 className="mb-3 font-serif-cn text-xl font-bold">{year}</h2>
          <div className="space-y-3">
            {(groups.get(year) ?? []).map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
```

`apps/web/src/components/FilterBar.tsx`：

```tsx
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
  const selectClass = "rounded-lg border border-line bg-surface px-2 py-1.5 text-sm";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        className={selectClass}
        value={filters.city}
        onChange={(e) => onChange({ ...filters, city: e.target.value })}
        aria-label="按城市筛选"
      >
        <option value="">全部城市</option>
        {cities.map((city) => (
          <option key={city} value={city}>
            {city}
          </option>
        ))}
      </select>
      <select
        className={selectClass}
        value={filters.performanceType}
        onChange={(e) => onChange({ ...filters, performanceType: e.target.value })}
        aria-label="按类型筛选"
      >
        <option value="">全部类型</option>
        {types.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-sm text-ink-2">
        <input
          type="checkbox"
          checked={filters.hasBilibili}
          onChange={(e) => onChange({ ...filters, hasBilibili: e.target.checked })}
        />
        仅有 B站 视频
      </label>
    </div>
  );
}

export type { Filters };
```

`apps/web/src/components/SetlistPanel.tsx`：

```tsx
import type { SetlistEntry } from "@nexttimeplayer/shared";
import { setlistStatusLabel } from "../lib/format";

export function SetlistPanel({ entries, status }: { entries: SetlistEntry[]; status: string }) {
  if (entries.length === 0) {
    return <p className="text-sm text-ink-2">暂无歌单记录（状态：{setlistStatusLabel(status)}）</p>;
  }
  const sections = new Map<string, SetlistEntry[]>();
  for (const entry of entries) {
    const bucket = sections.get(entry.section) ?? [];
    bucket.push(entry);
    sections.set(entry.section, bucket);
  }
  return (
    <div className="space-y-4">
      {[...sections.entries()].map(([section, items]) => (
        <div key={section}>
          {section !== "main" ? <p className="mb-2 text-xs font-medium uppercase text-ink-2">{section}</p> : null}
          <ol className="space-y-1.5">
            {[...items]
              .sort((a, b) => a.position - b.position)
              .map((entry) => (
                <li key={entry.id} className="flex gap-3 text-sm">
                  <span className="w-6 shrink-0 text-right text-ink-2">{entry.position}</span>
                  <span>
                    {entry.parts.map((p) => p.title).join(" + ")}
                    {entry.note ? `（${entry.note}）` : ""}
                  </span>
                </li>
              ))}
          </ol>
        </div>
      ))}
      <p className="text-xs text-ink-2">歌单完整度：{setlistStatusLabel(status)}</p>
    </div>
  );
}
```

`apps/web/src/components/LinkList.tsx`：

```tsx
import type { RecordLink } from "@nexttimeplayer/shared";

const isBilibili = (url: string) => /bilibili\.com|b23\.tv/.test(url);

export function LinkList({ links }: { links: RecordLink[] }) {
  if (links.length === 0) {
    return <p className="text-sm text-ink-2">暂无关联视频，欢迎通过贡献补充（M5 提供入口）。</p>;
  }
  return (
    <ul className="space-y-2">
      {links.map((link) => (
        <li key={link.url}>
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:border-accent"
          >
            <span className="shrink-0 rounded bg-line px-1.5 py-0.5 text-xs text-ink-2">
              {isBilibili(link.url) ? "B站" : "外链"}
            </span>
            <span className="truncate">{link.label}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
```

- [ ] **Step 4: 页面**

`apps/web/src/routes/HomePage.tsx`：

```tsx
import { useMemo, useState } from "react";
import { EventCard } from "../components/EventCard";
import { EmptyState } from "../components/EmptyState";
import { SearchBox } from "../components/SearchBox";
import { getSearchIndex, useCatalogStore } from "../lib/catalogStore";
import { searchEvents } from "../lib/search";

export function HomePage() {
  const events = useCatalogStore((s) => s.events);
  const ready = useCatalogStore((s) => s.ready);
  const sync = useCatalogStore((s) => s.sync);
  const [query, setQuery] = useState("");

  const results = useMemo(() => {
    const fuse = getSearchIndex();
    return fuse && query.trim() ? searchEvents(fuse, query, 20) : [];
  }, [query, events]);

  const recent = events.slice(0, 6);

  return (
    <div className="space-y-6">
      <SearchBox value={query} onChange={setQuery} />
      {sync.error && events.length > 0 ? (
        <p className="text-sm text-accent">资料库同步失败：{sync.error}（当前显示本地缓存内容）</p>
      ) : null}
      {!ready ? (
        <EmptyState title="正在加载资料库…" />
      ) : events.length === 0 ? (
        sync.error ? (
          <EmptyState title="资料库同步失败" hint={sync.error} />
        ) : (
          <EmptyState title="资料库为空" hint="请检查网络后到设置页手动更新" />
        )
      ) : query.trim() ? (
        results.length === 0 ? (
          <EmptyState title="没有匹配的演出" hint="换个关键词试试：城市、场馆或歌名" />
        ) : (
          <div className="space-y-3">
            {results.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        )
      ) : (
        <>
          <h2 className="font-serif-cn text-xl font-bold">最近演出</h2>
          <div className="space-y-3">
            {recent.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
```

`apps/web/src/routes/EventsPage.tsx`：

```tsx
import { useMemo, useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { FilterBar, type Filters } from "../components/FilterBar";
import { YearTimeline } from "../components/YearTimeline";
import { useCatalogStore } from "../lib/catalogStore";
import { performanceTypeLabel } from "../lib/format";

export function EventsPage() {
  const events = useCatalogStore((s) => s.events);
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

  return (
    <div className="space-y-5">
      <FilterBar cities={cities} types={types} filters={filters} onChange={setFilters} />
      {filtered.length === 0 ? (
        <EmptyState title="没有符合条件的演出" hint="调整筛选条件试试" />
      ) : (
        <YearTimeline events={filtered} />
      )}
    </div>
  );
}
```

`apps/web/src/routes/EventDetailPage.tsx`：

```tsx
import { Link, useParams } from "react-router";
import { EmptyState } from "../components/EmptyState";
import { LinkList } from "../components/LinkList";
import { SetlistPanel } from "../components/SetlistPanel";
import { useCatalogStore } from "../lib/catalogStore";
import { formatEventDate, performanceTypeLabel } from "../lib/format";

export function EventDetailPage() {
  const { id } = useParams();
  const event = useCatalogStore((s) => (id ? s.events.find((e) => e.id === id) : undefined));

  if (!event) {
    return <EmptyState title="未找到该演出" hint="可能已合并或移除，请从列表重新进入" />;
  }
  const { data } = event;
  return (
    <article className="space-y-6">
      <header className="space-y-2">
        <Link to="/events" className="text-sm text-accent">
          ← 返回时间轴
        </Link>
        <h1 className="font-serif-cn text-2xl font-bold leading-snug">{data.title}</h1>
        <p className="text-sm text-ink-2">
          {formatEventDate(data.time.date)} · {performanceTypeLabel(data.performanceType)} · {data.originalType}
        </p>
        <p className="text-sm text-ink-2">
          {[data.location.region, data.location.city, data.location.venue, data.location.address]
            .filter(Boolean)
            .join(" · ") || "地点未知"}
        </p>
      </header>
      <section>
        <h2 className="mb-2 font-serif-cn text-lg font-bold">歌单</h2>
        <SetlistPanel entries={data.setlist} status={data.setlistStatus} />
      </section>
      <section>
        <h2 className="mb-2 font-serif-cn text-lg font-bold">现场视频</h2>
        <LinkList links={data.links} />
      </section>
      <p className="text-xs text-ink-2">
        记录 revision {event.revision} · 更新于 {event.updatedAt.slice(0, 10)}
      </p>
    </article>
  );
}
```

`apps/web/src/routes/SettingsPage.tsx`：

```tsx
import { useCatalogStore } from "../lib/catalogStore";

export function SettingsPage() {
  const sync = useCatalogStore((s) => s.sync);
  const checkUpdates = useCatalogStore((s) => s.checkUpdates);
  const formatTime = (ts: number | null) =>
    ts === null ? "从未" : new Date(ts).toLocaleString("zh-CN", { hour12: false });

  return (
    <div className="space-y-6">
      <section className="space-y-2 rounded-xl border border-line bg-surface p-4">
        <h2 className="font-serif-cn text-lg font-bold">资料库</h2>
        <p className="text-sm text-ink-2">
          版本：{sync.releaseVersion !== null ? `r${sync.releaseVersion}` : "未同步"} · 上次同步：
          {formatTime(sync.lastSyncedAt)}
        </p>
        {sync.error ? <p className="text-sm text-accent">最近错误：{sync.error}</p> : null}
        <button
          type="button"
          onClick={() => void checkUpdates(true)}
          disabled={sync.running}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {sync.running ? "检查中…" : "检查更新"}
        </button>
      </section>
      <section className="space-y-1 rounded-xl border border-line bg-surface p-4 text-sm text-ink-2">
        <h2 className="font-serif-cn text-lg font-bold text-ink">关于</h2>
        <p>演出资料来自 fddm 公共资料库（CC BY 4.0），整理者：蛋黄猫、Ray。</p>
        <p>B站 视频版权归原作者所有；本应用仅做个人流式收听，不在服务端存储或再分发。</p>
      </section>
    </div>
  );
}
```

- [ ] **Step 5: 接线路由与启动加载**

`apps/web/src/app/App.tsx`（整体替换）：

```tsx
import { useEffect } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { Shell } from "../components/Shell";
import { useCatalogStore } from "../lib/catalogStore";
import { EventDetailPage } from "../routes/EventDetailPage";
import { EventsPage } from "../routes/EventsPage";
import { HomePage } from "../routes/HomePage";
import { SettingsPage } from "../routes/SettingsPage";

export function AppRoutes() {
  const load = useCatalogStore((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/events" element={<EventsPage />} />
        <Route path="/events/:id" element={<EventDetailPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Routes>
    </Shell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
```

`apps/web/src/main.tsx`（整体替换）：

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 6: 运行测试确认通过**

```bash
pnpm --filter web test        # 期望 pages 4 用例 + 既有测试全绿
pnpm --filter web typecheck
```

- [ ] **Step 7: 提交**

```bash
git add -A
git commit -m "feat: 首页搜索、时间轴筛选、演出详情与设置页（同步状态与手动更新）"
```

---

### Task 8: CI、Lint、开发文档与 M1 验收

**Files:**
- Create: `eslint.config.mjs`、`.github/workflows/ci.yml`
- Modify: `README.md`（补开发与验收说明）

**Interfaces:**
- Consumes: 全部前序任务
- Produces: `pnpm lint`、`pnpm typecheck`、`pnpm test`、`pnpm build` 全绿流水线

- [ ] **Step 1: ESLint flat config**

`eslint.config.mjs`：

```js
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/*.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
);
```

- [ ] **Step 2: CI 工作流**

`.github/workflows/ci.yml`：

```yaml
name: ci
on:
  push:
    branches: [main]
  pull_request: {}

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test
      - run: pnpm build
```

- [ ] **Step 3: README 增补**

在 `README.md` 末尾追加：

````markdown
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
````

- [ ] **Step 4: 全量验证 + 提交**

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test        # shared/sync/api/web 全绿
pnpm build       # web 产物生成
git add -A
git commit -m "chore: CI 流水线与 M1 开发/验收文档"
git push
```

真实网络冒烟（需人工执行并截图留档）：`pnpm dev:api` + `pnpm dev`，验证 `/api/catalog/latest` 返回 r5、首屏同步成功、609 场列表可浏览、tamper 用例已由集成测试覆盖。

---

## 计划自检记录

- **Spec 覆盖**：M1 验收（同步成功 / 二次启动走增量或跳过 / 篡改拒绝且旧数据可用 / 搜索 ≤100ms / 列表详情浏览）分别由 Task 6 集成测试（快照、节流、增量、篡改保留旧数据）与 Task 7 组件测试及页面实现覆盖；spec §4 的哈希算法、四层校验、无登录凭据在 Task 1/2/6 落实；§9.2 双主题 tokens 在 Task 4 落实（M1 跟随系统，手动切换留 M6）；§4.2 staging 表按设计使用。
- **占位符扫描**：无 TBD/TODO。Task 4 的占位页面与 Task 5 的占位 `syncNow` 均为显式临时件，分别被 Task 7、Task 6 完整替换并注明。
- **类型一致性**：`SyncOutcome` 在 Task 5 占位与 Task 6 最终实现签名一致；`catalogApi` 四方法签名在 Task 4 定义并被 Task 6 使用；`getSyncMeta`/`DEFAULT_SYNC_META` 在 Task 5 定义、Task 6 使用；`AppRoutes` 在 Task 4 导出、Task 7 保持同名导出供测试复用。
- **已知取舍**：`apps/web` 测试不 mock 全局 fetch——页面测试中事件已预写入库，`load()` 不触发网络；`vitest`/`typescript` 统一由根 devDeps 提供，pnpm 脚本 PATH 含工作区根 `node_modules/.bin`。
