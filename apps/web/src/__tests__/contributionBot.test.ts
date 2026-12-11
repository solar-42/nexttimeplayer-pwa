import { afterEach, describe, expect, it, vi } from "vitest";
import type { ContributionPlan } from "@nexttimeplayer/shared";
import { ContributionBotError, submitBotContribution } from "../lib/contribution/submitBot";

afterEach(() => {
  vi.unstubAllGlobals();
});

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const SOURCE_ID = "22222222-2222-4222-8222-222222222222";
const NOW_TEXT = "2026-12-11T00:00:00Z";

const PLAN: ContributionPlan = {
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

  it("maps stale-record validation failures to a refresh prompt", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "invalid_contribution", code: "revision_not_bumped" }, { status: 422 }),
      ),
    );
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      code: "revision_not_bumped",
      status: 422,
      message: "线上资料已更新，请刷新当前记录并重新同步后再编辑（revision_not_bumped）",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "invalid_contribution", code: "sources_not_preserved" }, { status: 422 }),
      ),
    );
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      message: "线上资料已更新，请刷新当前记录并重新同步后再编辑（sources_not_preserved）",
    });
  });

  it("maps other validation failures to a check-and-retry prompt", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "invalid_contribution", code: "field_not_allowed" }, { status: 422 }),
      ),
    );
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      code: "field_not_allowed",
      status: 422,
      message: "提交内容未通过校验，请检查修改后重试（field_not_allowed）",
    });
  });

  it("keeps a generic fallback for unknown validation codes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "invalid_contribution", code: "brand_new_code" }, { status: 422 }),
      ),
    );
    await expect(submitBotContribution(INPUT)).rejects.toMatchObject({
      code: "brand_new_code",
      message: "提交未通过校验（brand_new_code）",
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
