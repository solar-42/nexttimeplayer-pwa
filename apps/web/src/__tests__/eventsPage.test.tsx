import type { PublicRecord } from "@nexttimeplayer/shared";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { useCatalogStore } from "../lib/catalogStore";
import { db } from "../lib/db";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

function makeEvent(
  suffix: string,
  date: string,
  city: string,
  performanceType: string,
  bilibili = false,
): PublicRecord {
  return {
    schemaVersion: 1,
    id: `22222222-2222-4222-8222-22222222222${suffix}`,
    kind: "event",
    revision: 1,
    updatedAt: "2026-11-30T00:00:00.000Z",
    sources: [],
    data: {
      title: `${city}站${date.slice(0, 4)}`,
      artistIds: [],
      performanceType,
      originalType: "",
      status: "unknown",
      time: { date },
      location: { mode: "physical", city, region: "某省", venue: `${city}场馆`, address: city },
      setlistStatus: "unknown",
      setlist: [],
      links: bilibili
        ? [{ label: `${city}现场`, url: "https://www.bilibili.com/video/BV1Md4y1T7VW/", kind: "other" }]
        : [],
    },
  };
}

beforeEach(async () => {
  await db.records.clear();
  await db.syncMeta.clear();
  await db.records.bulkPut([
    makeEvent("1", "2022-05-14", "长春", "concert"),
    makeEvent("2", "2022-09-03", "上海", "festival"),
    makeEvent("3", "2023-03-18", "上海", "concert", true),
    makeEvent("4", "2023-10-01", "北京", "commercial_gala"),
  ]);
  useCatalogStore.setState({
    ready: false,
    events: [],
    sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },
  });
});

function renderTimeline() {
  return render(
    <MemoryRouter initialEntries={["/events"]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

async function ready() {
  await screen.findByRole("heading", { name: "2023" });
}

const yearSelect = () => screen.getByLabelText("按年份筛选");
const citySelect = () => screen.getByLabelText("按城市筛选");
const typeSelect = () => screen.getByLabelText("按类型筛选");

describe("EventsPage 年份联动筛选", () => {
  it("narrows city and type options by the selected year", async () => {
    const user = userEvent.setup();
    renderTimeline();
    await ready();

    await user.selectOptions(yearSelect(), "2023");

    expect(within(citySelect()).getByRole("option", { name: "上海" })).toBeInTheDocument();
    expect(within(citySelect()).getByRole("option", { name: "北京" })).toBeInTheDocument();
    expect(within(citySelect()).queryByRole("option", { name: "长春" })).not.toBeInTheDocument();
    expect(within(typeSelect()).getByRole("option", { name: "专场" })).toBeInTheDocument();
    expect(within(typeSelect()).getByRole("option", { name: "商业晚会" })).toBeInTheDocument();
    expect(within(typeSelect()).queryByRole("option", { name: "音乐节" })).not.toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "2023" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "2022" })).not.toBeInTheDocument();
    expect(screen.getByText("上海站2023")).toBeInTheDocument();
    expect(screen.getByText("北京站2023")).toBeInTheDocument();
    expect(screen.queryByText("上海站2022")).not.toBeInTheDocument();
  });

  it("narrows year options by the selected city and restores them after reset", async () => {
    const user = userEvent.setup();
    renderTimeline();
    await ready();

    await user.selectOptions(citySelect(), "北京");
    expect(within(yearSelect()).getByRole("option", { name: "2023" })).toBeInTheDocument();
    expect(within(yearSelect()).queryByRole("option", { name: "2022" })).not.toBeInTheDocument();
    expect(screen.getByText("北京站2023")).toBeInTheDocument();
    expect(screen.queryByText("上海站2023")).not.toBeInTheDocument();

    await user.selectOptions(citySelect(), "");
    expect(within(yearSelect()).getByRole("option", { name: "2022" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2022" })).toBeInTheDocument();
    expect(screen.getByText("长春站2022")).toBeInTheDocument();
    expect(screen.getByText("上海站2022")).toBeInTheDocument();
  });

  it("narrows year options by the selected type", async () => {
    const user = userEvent.setup();
    renderTimeline();
    await ready();

    await user.selectOptions(typeSelect(), "商业晚会");
    expect(within(yearSelect()).getByRole("option", { name: "2023" })).toBeInTheDocument();
    expect(within(yearSelect()).queryByRole("option", { name: "2022" })).not.toBeInTheDocument();
    expect(screen.getByText("北京站2023")).toBeInTheDocument();
    expect(screen.queryByText("上海站2023")).not.toBeInTheDocument();
  });

  it("keeps facet options independent of the B站 switch", async () => {
    const user = userEvent.setup();
    renderTimeline();
    await ready();

    await user.selectOptions(yearSelect(), "2023");
    await user.click(screen.getByRole("switch", { name: "仅有 B站 视频" }));

    expect(within(citySelect()).getByRole("option", { name: "北京" })).toBeInTheDocument();
    expect(screen.getByText("上海站2023")).toBeInTheDocument();
    expect(screen.queryByText("北京站2023")).not.toBeInTheDocument();
  });
});
