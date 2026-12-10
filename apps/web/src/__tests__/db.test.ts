import type { PublicRecord } from "@nexttimeplayer/shared";
import { describe, expect, it } from "vitest";
import { NtpDB } from "../lib/db";

let counter = 0;
const makeDb = () => new NtpDB(`test-${counter++}`);

function eventRecord(id: string, title: string, date: string): PublicRecord {
  return {
    schemaVersion: 1,
    id,
    kind: "event",
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title,
      date,
      artistIds: [],
      performanceType: "concert",
      originalType: "巡演",
      status: "unknown",
      time: { date },
      location: { mode: "physical", city: "北京", region: "北京", venue: "MAO", address: "北京" },
      setlistStatus: "partial",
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
  };
}

describe("NtpDB", () => {
  it("stores and queries records by kind", async () => {
    const d = makeDb();
    await d.records.bulkPut([
      eventRecord("11111111-1111-4111-8111-111111111111", "演出一", "2023-05-01"),
      eventRecord("22222222-2222-4222-8222-222222222222", "演出二", "2024-06-02"),
    ]);
    const events = await d.records.where("kind").equals("event").toArray();
    expect(events).toHaveLength(2);
    await d.delete();
  });

  it("stores sync metadata in a singleton row", async () => {
    const d = makeDb();
    await d.syncMeta.put({
      id: 1,
      datasetId: "fddm",
      releaseVersion: 5,
      stateSha256: "a".repeat(64),
      lastCheckedAt: 1,
      lastSyncedAt: 2,
      lastError: null,
    });
    expect((await d.syncMeta.get(1))?.releaseVersion).toBe(5);
    await d.delete();
  });
});
