import type { PublicRecord } from "@nexttimeplayer/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCatalogStore } from "../lib/catalogStore";
import { db } from "../lib/db";
import { formatEventDate, performanceTypeLabel } from "../lib/format";
import { buildSearchIndex, searchEvents } from "../lib/search";

vi.mock("../lib/sync", () => ({
  syncNow: vi.fn(async () => ({ status: "throttled", releaseVersion: null })),
}));

const events = [
  {
    schemaVersion: 1,
    id: "11111111-1111-4111-8111-111111111111",
    kind: "event",
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title: "房东的猫 北京站",
      time: { date: "2024-06-02" },
      location: { city: "北京", region: "北京", venue: "MAO Livehouse", mode: "physical", address: null },
      performanceType: "concert",
      originalType: "巡演",
      status: "unknown",
      setlistStatus: "partial",
      artistIds: [],
      setlist: [
        {
          id: "49307814-94f9-5696-b157-decd1cfc3a2e",
          position: 1,
          section: "main",
          parts: [{ title: "云烟成雨" }],
        },
      ],
      links: [],
    },
  },
  {
    schemaVersion: 1,
    id: "22222222-2222-4222-8222-222222222222",
    kind: "event",
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title: "草莓音乐节",
      time: { date: "2023-05-01" },
      location: { city: "上海", region: "上海", venue: "世博公园", mode: "physical", address: null },
      performanceType: "festival",
      originalType: "音乐节",
      status: "unknown",
      setlistStatus: "unknown",
      artistIds: [],
      setlist: [],
      links: [],
    },
  },
] as unknown as PublicRecord[];

beforeEach(async () => {
  await db.records.clear();
  await db.syncMeta.clear();
  await db.staging.clear();
});

describe("catalogStore", () => {
  it("skips event rows whose data fails schema validation", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const valid = events[0]!;
    const broken = {
      schemaVersion: 1,
      id: "44444444-4444-4444-8444-444444444444",
      kind: "event",
      revision: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      sources: [],
      data: { title: "坏数据" },
    } as unknown as PublicRecord;
    await db.records.bulkPut([valid, broken]);
    await useCatalogStore.getState().load();
    const loaded = useCatalogStore.getState().events;
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.id).toBe(valid.id);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    await db.records.clear();
    await db.syncMeta.clear();
  });
});

describe("search", () => {
  it("finds events by song title inside the setlist", () => {
    const fuse = buildSearchIndex(events as never);
    expect(searchEvents(fuse, "云烟成雨")[0]?.id).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("finds events by venue", () => {
    const fuse = buildSearchIndex(events as never);
    expect(searchEvents(fuse, "MAO")[0]?.id).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("returns empty for blank queries", () => {
    const fuse = buildSearchIndex(events as never);
    expect(searchEvents(fuse, "  ")).toEqual([]);
  });
});

describe("format", () => {
  it("formats dates as-is", () => {
    expect(formatEventDate("2022-07-29")).toBe("2022.07.29");
    expect(formatEventDate("2022-07")).toBe("2022.07");
    expect(formatEventDate(null)).toBe("日期未知");
  });

  it("labels performance types", () => {
    expect(performanceTypeLabel("festival")).toBe("音乐节");
    expect(performanceTypeLabel("custom_type")).toBe("custom_type");
  });
});
