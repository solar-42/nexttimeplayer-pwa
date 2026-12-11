import { base64ToBytes, eventRecordSchema, type EventRecord } from "@nexttimeplayer/shared";
import { z } from "zod";

const GITHUB_API = "https://api.github.com";
const UPSTREAM = "solar-42/fddm";
const TIMEOUT_MS = 15_000;
const FORK_POLL_INTERVAL_MS = 2_000;
const FORK_MAX_WAIT_MS = 30_000;

export type GitHubDirectErrorCode = "http" | "invalid_payload" | "fork_timeout" | "fork_conflict" | "pr_conflict";

export class GitHubDirectError extends Error {
  constructor(
    public readonly code: GitHubDirectErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GitHubDirectError";
  }
}

function ghHeaders(token: string | null, extra?: HeadersInit): Headers {
  const headers = new Headers();
  headers.set("Accept", "application/vnd.github+json");
  headers.set("User-Agent", "NextTimePlayer");
  if (token !== null) headers.set("Authorization", `Bearer ${token}`);
  if (extra !== undefined) {
    new Headers(extra).forEach((value, key) => {
      headers.set(key, value);
    });
  }
  return headers;
}

async function ghFetch(token: string | null, url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, headers: ghHeaders(token, init.headers), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new GitHubDirectError("http", "无法连接 GitHub");
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new GitHubDirectError("invalid_payload", "响应 JSON 无效");
  }
}

const contentFileSchema = z.object({
  sha: z.string().min(1),
  content: z.string(),
});

const fileShaSchema = z.object({
  sha: z.string().min(1),
});

const forkRefSchema = z.object({
  object: z.object({
    sha: z.string().min(1),
  }),
});

const pullSummarySchema = z.object({
  number: z.number(),
  html_url: z.string().min(1),
});

const pullStateSchema = z.object({
  state: z.enum(["open", "closed"]),
  merged: z.boolean().optional(),
  mergeable: z.boolean().nullable().optional(),
});

export interface UpstreamEventFile {
  sha: string;
  record: EventRecord;
}

export async function getUpstreamEventFile(token: string, eventId: string): Promise<UpstreamEventFile | null> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${UPSTREAM}/contents/data/events/${eventId}.json?ref=main`);
  if (res.status === 404) return null;
  if (!res.ok) throw new GitHubDirectError("http", `读取记录失败（HTTP ${res.status}）`);
  const file = contentFileSchema.safeParse(await readJson(res));
  if (!file.success) throw new GitHubDirectError("invalid_payload", "记录响应格式无效");
  const text = new TextDecoder().decode(base64ToBytes(file.data.content.replace(/\s+/g, "")));
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    throw new GitHubDirectError("invalid_payload", "记录 JSON 无效");
  }
  const record = eventRecordSchema.safeParse(decoded);
  if (!record.success) throw new GitHubDirectError("invalid_payload", "记录未通过 schema 校验");
  return { sha: file.data.sha, record: record.data };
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
  const file = fileShaSchema.safeParse(await readJson(res));
  if (!file.success) throw new GitHubDirectError("invalid_payload", "fork 文件响应格式无效");
  return file.data.sha;
}

export async function getForkMainCommitSha(token: string, login: string): Promise<string> {
  const res = await ghFetch(token, `${GITHUB_API}/repos/${login}/fddm/git/ref/heads/main`);
  if (!res.ok) throw new GitHubDirectError("http", `fork 分支查询失败（HTTP ${res.status}）`);
  const ref = forkRefSchema.safeParse(await readJson(res));
  if (!ref.success) throw new GitHubDirectError("invalid_payload", "fork 分支响应格式无效");
  return ref.data.object.sha;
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
  const pull = pullSummarySchema.safeParse(await readJson(res));
  if (!pull.success) throw new GitHubDirectError("invalid_payload", "创建 PR 响应格式无效");
  return { number: pull.data.number, htmlUrl: pull.data.html_url };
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
  const pull = pullStateSchema.safeParse(await readJson(res));
  if (!pull.success) throw new GitHubDirectError("invalid_payload", "PR 状态响应格式无效");
  return {
    state: pull.data.state,
    merged: pull.data.merged === true,
    mergeable: pull.data.mergeable ?? null,
  };
}
