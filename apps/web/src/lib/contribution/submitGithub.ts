import { bytesToBase64, prettyRecordJson, type ContributionPlan } from "@nexttimeplayer/shared";
import {
  GitHubDirectError,
  createForkBranch,
  createPullViaProxy,
  ensureFork,
  getForkFileSha,
  getForkMainCommitSha,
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
    // 建分支的 sha 必须是提交 sha（refs API 语义），不能复用文件 blob sha
    const forkCommitSha = await getForkMainCommitSha(input.token, input.login);
    await createForkBranch(input.token, input.login, branch, forkCommitSha);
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
