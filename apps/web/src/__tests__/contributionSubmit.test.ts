import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContributionPlan, ContributionSourceRecord, EventRecord } from "@nexttimeplayer/shared";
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

const CURRENT_RECORD: EventRecord = {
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

const AFTER_RECORD: EventRecord = {
  ...CURRENT_RECORD,
  revision: 6,
  updatedAt: NOW_TEXT,
  sources: [
    ...CURRENT_RECORD.sources,
    { sourceId: SOURCE_ID, locator: "来源：巡演群公告截图", fields: ["/data/location/city"] },
  ],
  data: { ...CURRENT_RECORD.data, location: { ...CURRENT_RECORD.data.location, city: "上海" } },
};

const SOURCE_RECORD: ContributionSourceRecord = {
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

const PLAN: ContributionPlan = {
  scenario: "correction",
  eventRecord: AFTER_RECORD,
  sourceRecord: SOURCE_RECORD,
  changedFields: ["/data/location/city"],
};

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
    // fork main 分支的提交 sha
    {
      match: (url) => url === "https://api.github.com/repos/octocat/fddm/git/ref/heads/main",
      handle: () => Response.json({ object: { sha: "commit1" } }),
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
    expect(body).toContain("- [x] 未包含私人数据与未获分发依据的正文（提交前已在 App 内勾选确认）");
    expect(body).toContain("- [x] App 内已做 schema 预校验；仓库 CI 将执行完整校验");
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
    expect(body).toContain("- [x] 未包含私人数据与未获分发依据的正文（提交前已在 App 内勾选确认）");
    expect(body).toContain("- [x] App 内已做 schema 预校验；仓库 CI 将执行完整校验");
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
      sha: "commit1",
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
      { match: (url) => url === "https://api.github.com/repos/octocat/fddm/git/ref/heads/main", handle: () => Response.json({ object: { sha: "commit1" } }) },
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
    expect(new Headers(init.headers).get("authorization")).toBeNull();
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
