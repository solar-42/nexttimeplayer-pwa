import type { PublicRecord } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "../app/App";
import { useCatalogStore } from "../lib/catalogStore";
import { db } from "../lib/db";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

const eventId = "11111111-1111-4111-8111-111111111111";

const record: PublicRecord = {
  schemaVersion: 1,
  id: eventId,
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
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: "长春" },
    setlistStatus: "partial",
    setlist: [
      {
        id: "49307814-94f9-5696-b157-decd1cfc3a2e",
        position: 1,
        section: "main",
        parts: [{ title: "秋酿" }],
      },
    ],
    links: [
      { label: "长春站全场", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/", kind: "other" },
    ],
  },
};

beforeEach(async () => {
  await db.records.clear();
  await db.syncMeta.clear();
  await db.records.put(record);
  useCatalogStore.setState({
    ready: false,
    events: [],
    sync: { releaseVersion: null, lastSyncedAt: null, error: null, running: false },
  });
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe("pages", () => {
  it("lists events on the timeline", async () => {
    renderAt("/events");
    expect(await screen.findByText("长春站巡演")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "2022" })).toBeInTheDocument();
  });

  it("searches by song title from home", async () => {
    const user = userEvent.setup();
    renderAt("/");
    const input = await screen.findByLabelText("搜索演出");
    await user.type(input, "秋酿");
    expect(await screen.findByText("长春站巡演")).toBeInTheDocument();
  });

  it("renders setlist and links on the detail page", async () => {
    renderAt(`/events/${eventId}`);
    expect(await screen.findByText("秋酿")).toBeInTheDocument();
    expect(screen.getByText("长春站全场")).toBeInTheDocument();
    expect(screen.getByText("B站")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "长春站巡演" })).toBeInTheDocument();
  });

  it("shows the data version in settings", async () => {
    await db.syncMeta.put({
      id: 1,
      datasetId: "fddm",
      releaseVersion: 5,
      stateSha256: "a".repeat(64),
      lastCheckedAt: Date.now(),
      lastSyncedAt: Date.now(),
      lastError: null,
    });
    renderAt("/settings");
    expect(await screen.findByText(/版本：r5/)).toBeInTheDocument();
  });

  it("keeps recent events visible when background sync fails", async () => {
    const { syncNow } = await import("../lib/sync");
    vi.mocked(syncNow).mockResolvedValueOnce({
      status: "error",
      releaseVersion: null,
      error: "网络不可用",
    });
    renderAt("/");
    expect(await screen.findByText(/资料库同步失败：网络不可用/)).toBeInTheDocument();
    expect(screen.getByText("长春站巡演")).toBeInTheDocument();
  });
});
