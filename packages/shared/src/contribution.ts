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

export type CorrectionKey = "title" | "date" | "city" | "region" | "venue" | "address";

export const CORRECTION_PATHS: Readonly<Record<CorrectionKey, string>> = {
  title: "/data/title",
  date: "/data/time/date",
  city: "/data/location/city",
  region: "/data/location/region",
  venue: "/data/location/venue",
  address: "/data/location/address",
};
export type CorrectionChanges = Partial<Record<CorrectionKey, string | null>>;

const LINKS_PATH = "/data/links";
type LocationKey = Extract<CorrectionKey, "city" | "region" | "venue" | "address">;
const LOCATION_WHITELIST: readonly LocationKey[] = ["city", "region", "venue", "address"];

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
    const entries = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]): [string, unknown] => [key, normalizeObject(entry)]);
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

const BILI_VIDEO_PATH_RE = /^\/video\/([^/]+)\/?$/;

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
    const bvid = BILI_VIDEO_PATH_RE.exec(url.pathname)?.[1];
    if (bvid !== undefined && BVID_RE.test(bvid)) {
      return { kind: "video", url: `https://www.bilibili.com/video/${bvid}/` };
    }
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
