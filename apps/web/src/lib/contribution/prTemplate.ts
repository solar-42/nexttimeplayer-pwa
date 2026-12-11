import {
  CORRECTION_PATHS,
  sameJson,
  type CorrectionKey,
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

type LocationKey = Extract<CorrectionKey, "city" | "region" | "venue" | "address">;
const LOCATION_KEYS: readonly LocationKey[] = ["city", "region", "venue", "address"];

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
    "- [x] 未包含私人数据与未获分发依据的正文（提交前已在 App 内勾选确认）",
    "- [x] App 内已做 schema 预校验；仓库 CI 将执行完整校验",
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
