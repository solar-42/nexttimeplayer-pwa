import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContributionsPage } from "../routes/ContributionsPage";
import { useCatalogStore } from "../lib/catalogStore";
import { db } from "../lib/db";
import { getPullState } from "../lib/contribution/githubDirect";

vi.mock("../lib/contribution/githubDirect", () => ({
  getPullState: vi.fn(),
}));

const EVENT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

const EVENT: EventRecord = {
  schemaVersion: 1,
  id: EVENT_ID,
  kind: "event",
  revision: 5,
  updatedAt: "2026-11-30T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "EP巡演",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: null },
    setlistStatus: "partial",
    setlist: [],
    links: [],
  },
};

const BASE_ROW = {
  recordId: EVENT_ID,
  branch: "contribute/evt-1",
  prUrl: "https://github.com/solar-42/fddm/pull/1",
  prNumber: 1,
  status: "pr_open",
  channel: "bot" as const,
  title: "资料修正：长春站巡演",
  targetRevision: 6,
  createdAt: 1,
  updatedAt: 1,
};

beforeEach(async () => {
  await db.contributions.clear();
  vi.mocked(getPullState).mockReset();
  useCatalogStore.setState({
    ready: true,
    events: [EVENT],
    sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },
  });
});

function renderPage() {
  return render(
    <MemoryRouter>
      <ContributionsPage />
    </MemoryRouter>,
  );
}

describe("ContributionsPage", () => {
  it("shows the empty state without contributions", async () => {
    renderPage();
    expect(await screen.findByText("还没有贡献记录")).toBeInTheDocument();
  });

  it("renders status labels and marks merged contributions published", async () => {
    await db.contributions.add({ ...BASE_ROW, status: "merged", targetRevision: 5 });
    await db.contributions.add({ ...BASE_ROW, recordId: OTHER_ID, prNumber: 2, status: "pr_open" });
    await db.contributions.add({ ...BASE_ROW, recordId: OTHER_ID, prNumber: 3, status: "closed" });
    renderPage();
    expect(await screen.findByText("已发布")).toBeInTheDocument();
    expect(screen.getByText("进行中")).toBeInTheDocument();
    expect(screen.getByText("已关闭")).toBeInTheDocument();
    expect(screen.getByText("进行中").closest("[data-tone]")).toHaveAttribute("data-tone", "info");
    expect(screen.getByText("已发布").closest("[data-tone]")).toHaveAttribute("data-tone", "neutral");
    expect(screen.getByText("已关闭").closest("[data-tone]")).toHaveAttribute("data-tone", "danger");
  });

  it("refreshes open contributions on demand", async () => {
    await db.contributions.add({ ...BASE_ROW, prNumber: 4, targetRevision: 9 });
    vi.mocked(getPullState).mockResolvedValue({ state: "closed", merged: true, mergeable: null });
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText("进行中")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "刷新状态" }));
    expect(await screen.findByText("已合并 · 等待发布")).toBeInTheDocument();
    expect(vi.mocked(getPullState)).toHaveBeenCalledWith(4);
  });
});
