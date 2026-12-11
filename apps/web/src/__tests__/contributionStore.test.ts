import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../lib/db";
import {
  findOpenContribution,
  listContributions,
  markPublishedContributions,
  recordContribution,
  refreshContributionStatuses,
} from "../lib/contribution/store";
import { getPullState } from "../lib/contribution/githubDirect";

vi.mock("../lib/contribution/githubDirect", () => ({
  getPullState: vi.fn(),
}));

const RECORD_ID = "11111111-1111-4111-8111-111111111111";

const BASE_ROW = {
  recordId: RECORD_ID,
  branch: "contribute/evt-1",
  prUrl: "https://github.com/solar-42/fddm/pull/4",
  prNumber: 4,
  channel: "bot" as const,
  title: "资料修正：长春站巡演",
  targetRevision: 6,
};

beforeEach(async () => {
  await db.contributions.clear();
  vi.mocked(getPullState).mockReset();
});

describe("contribution store", () => {
  it("records contributions as pr_open and lists newest first", async () => {
    const first = await recordContribution(BASE_ROW);
    const second = await recordContribution({ ...BASE_ROW, prNumber: 5 });
    const rows = await listContributions();
    expect(rows.map((row) => row.status)).toEqual(["pr_open", "pr_open"]);
    expect(rows[0]?.id).toBe(second);
    expect(rows[1]?.id).toBe(first);
  });

  it("finds open or merged contributions and ignores finished ones", async () => {
    await recordContribution(BASE_ROW);
    expect(await findOpenContribution(RECORD_ID)).not.toBeNull();
    await db.contributions.clear();
    await db.contributions.add({ ...BASE_ROW, status: "published", createdAt: 1, updatedAt: 1 });
    expect(await findOpenContribution(RECORD_ID)).toBeNull();
  });

  it("refreshes pr_open rows from GitHub state", async () => {
    const mergedId = await recordContribution(BASE_ROW);
    const closedId = await recordContribution({ ...BASE_ROW, prNumber: 8 });
    const rows = await listContributions();
    vi.mocked(getPullState).mockImplementation(async (prNumber) => {
      if (prNumber === 4) return { state: "closed", merged: true, mergeable: null };
      if (prNumber === 8) return { state: "closed", merged: false, mergeable: null };
      return { state: "open", merged: false, mergeable: true };
    });
    const result = await refreshContributionStatuses(rows);
    expect(result.failed).toBe(0);
    const stored = await db.contributions.toArray();
    expect(stored.find((row) => row.id === mergedId)?.status).toBe("merged");
    expect(stored.find((row) => row.id === closedId)?.status).toBe("closed");
  });

  it("counts refresh failures without throwing", async () => {
    await recordContribution(BASE_ROW);
    const rows = await listContributions();
    vi.mocked(getPullState).mockRejectedValue(new Error("offline"));
    const result = await refreshContributionStatuses(rows);
    expect(result.failed).toBe(1);
    expect((await db.contributions.toArray())[0]?.status).toBe("pr_open");
  });

  it("marks merged contributions published once the revision lands", async () => {
    await db.contributions.add({ ...BASE_ROW, status: "merged", createdAt: 1, updatedAt: 1 });
    expect(await markPublishedContributions(new Map([[RECORD_ID, 5]]))).toBe(0);
    expect(await markPublishedContributions(new Map([[RECORD_ID, 6]]))).toBe(1);
    expect((await db.contributions.toArray())[0]?.status).toBe("published");
  });
});
