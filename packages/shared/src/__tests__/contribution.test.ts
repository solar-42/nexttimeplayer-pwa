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

function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`缺少索引 ${index} 的元素`);
  return item;
}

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
    const droppedSources = { ...plan.eventRecord, sources: [nth(plan.eventRecord.sources, 1)] };
    expect(validateContributionRecords({ before, after: droppedSources, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "sources_not_preserved",
    });
  });

  it("rejects wrong sourceRef fields, updatedAt mismatch and mixed scenarios", () => {
    const plan = correctionPlan();
    const wrongFields = structuredClone(plan.eventRecord);
    nth(wrongFields.sources, 1).fields = ["/data/title"];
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
    prepended.data.links = [nth(prepended.data.links, 1), ...before.data.links];
    expect(validateContributionRecords({ before, after: prepended, sourceRecord: plan.sourceRecord })).toEqual({
      ok: false,
      code: "links_invalid",
    });
    const wrongKind = structuredClone(plan.eventRecord);
    nth(wrongKind.data.links, 1).kind = "video";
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
