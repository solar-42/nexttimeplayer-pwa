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

// 校验码与 shared validateContributionRecords 保持一致，新增未知码走兜底文案。
const STALE_VALIDATION_CODES: ReadonlySet<string> = new Set([
  "revision_not_bumped",
  "updated_at_mismatch",
  "updated_at_backwards",
  "sources_not_preserved",
]);

const VALIDATION_CODES: ReadonlySet<string> = new Set([
  "id_mismatch",
  "schema_version_changed",
  "updated_at_invalid",
  "source_record_invalid",
  "field_not_allowed",
  "links_invalid",
  "link_not_allowed",
  "mixed_scenarios",
  "invalid_title",
  "invalid_date",
  "no_changes",
  "source_id_mismatch",
  "source_fields_mismatch",
]);

function validationMessage(code: string): string {
  if (STALE_VALIDATION_CODES.has(code)) {
    return `线上资料已更新，请刷新当前记录并重新同步后再编辑（${code}）`;
  }
  if (VALIDATION_CODES.has(code)) {
    return `提交内容未通过校验，请检查修改后重试（${code}）`;
  }
  return `提交未通过校验（${code}）`;
}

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
    throw new ContributionBotError(failure.code, res.status, validationMessage(failure.code));
  }
  const code = failure.error ?? "unknown";
  throw new ContributionBotError(code, res.status, BOT_MESSAGES[code] ?? "提交失败，请稍后再试");
}
