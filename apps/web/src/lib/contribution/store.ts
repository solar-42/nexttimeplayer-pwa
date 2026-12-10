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
  const id = await db.contributions.add({ ...row, status: "pr_open", createdAt: now, updatedAt: now });
  if (typeof id !== "number") throw new Error("贡献记录主键生成失败");
  return id;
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
      if (state === null) {
        failed += 1;
        next.push(row);
        continue;
      }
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
