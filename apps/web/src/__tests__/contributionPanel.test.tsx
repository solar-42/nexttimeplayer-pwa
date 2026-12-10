import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContributionPanel } from "../components/ContributionPanel";
import { db } from "../lib/db";

const EVENT_ID = "11111111-1111-4111-8111-111111111111";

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

beforeEach(async () => {
  await db.contributions.clear();
  sessionStorage.clear();
  localStorage.clear();
});

function renderPanel() {
  return render(
    <MemoryRouter>
      <ContributionPanel event={EVENT} />
    </MemoryRouter>,
  );
}

describe("ContributionPanel", () => {
  it("prefills fields and disables submission when offline", () => {
    const spy = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    renderPanel();
    expect(screen.getByLabelText("演出标题")).toHaveValue("长春站巡演");
    expect(screen.getByText("需要联网完成贡献")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "预览变更" })).toBeDisabled();
    spy.mockRestore();
  });

  it("previews a correction and submits it through the bot channel", async () => {
    const user = userEvent.setup();
    renderPanel();
    const city = screen.getByLabelText("城市");
    await user.clear(city);
    await user.type(city, "上海");
    await user.type(screen.getByLabelText("修改说明"), "巡演群公告截图与现场海报");
    await user.click(screen.getByRole("button", { name: "预览变更" }));

    const diff = await screen.findByTestId("contribution-diff");
    expect(within(diff).getByText("+ 上海")).toBeInTheDocument();
    expect(screen.getByText(/无账号代提交/)).toBeInTheDocument();

    await user.click(screen.getByLabelText("我已确认以上内容真实准确"));
    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json(
        { prUrl: "https://github.com/solar-42/fddm/pull/9", prNumber: 9, branch: "bot/contribute/x" },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await user.click(screen.getByRole("button", { name: "提交贡献" }));
    expect(await screen.findByText(/提交成功/)).toBeInTheDocument();

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/gh/contribute");
    const sent = JSON.parse(String((init as RequestInit).body)) as {
      record: { revision: number; data: { location: { city: string | null } } };
      turnstileToken: string;
    };
    expect(sent.record.revision).toBe(6);
    expect(sent.record.data.location.city).toBe("上海");
    expect(sent.turnstileToken).toBe("");
    const rows = await db.contributions.toArray();
    expect(rows[0]).toMatchObject({
      recordId: EVENT_ID,
      channel: "bot",
      status: "pr_open",
      targetRevision: 6,
      prNumber: 9,
    });
  });

  it("surfaces build errors before any network call", async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.type(screen.getByLabelText("修改说明"), "巡演群公告截图与现场海报");
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    expect(await screen.findByText("没有检测到任何修改")).toBeInTheDocument();
  });

  it("asks for confirmation when an open contribution exists", async () => {
    const user = userEvent.setup();
    await db.contributions.add({
      recordId: EVENT_ID,
      branch: "contribute/evt-1",
      prUrl: "https://github.com/solar-42/fddm/pull/7",
      prNumber: 7,
      status: "pr_open",
      channel: "github",
      title: "资料修正：长春站巡演",
      targetRevision: 5,
      createdAt: 1,
      updatedAt: 1,
    });
    renderPanel();
    const city = screen.getByLabelText("城市");
    await user.clear(city);
    await user.type(city, "上海");
    await user.type(screen.getByLabelText("修改说明"), "巡演群公告截图与现场海报");
    await user.click(screen.getByRole("button", { name: "预览变更" }));
    await screen.findByTestId("contribution-diff");
    await user.click(screen.getByLabelText("我已确认以上内容真实准确"));
    await user.click(screen.getByRole("button", { name: "提交贡献" }));
    expect(await screen.findByText(/已有进行中的贡献/)).toBeInTheDocument();
    const duplicateLink = screen.getByRole("link", { name: /PR #7/ });
    expect(duplicateLink).toHaveAttribute("href", "https://github.com/solar-42/fddm/pull/7");
    expect(duplicateLink).toHaveAttribute("target", "_blank");

    const fetchMock = vi.fn<typeof fetch>(async () =>
      Response.json(
        { prUrl: "https://github.com/solar-42/fddm/pull/9", prNumber: 9, branch: "bot/contribute/x" },
        { status: 201 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await user.click(screen.getByRole("button", { name: "仍然提交" }));
    expect(await screen.findByText(/提交成功/)).toBeInTheDocument();
  });
});
