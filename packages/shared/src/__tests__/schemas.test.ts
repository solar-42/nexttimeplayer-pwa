import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { channelSchema, manifestSchema } from "../release";
import { eventRecordSchema, recordShellSchema } from "../record";

const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));
const readJson = (name: string) => JSON.parse(readFileSync(join(fixtures, name), "utf8"));

describe("release schemas", () => {
  it("parses the real channel document", () => {
    const channel = channelSchema.parse(readJson("latest.json"));
    expect(channel.protocolVersion).toBe(3);
    expect(channel.releaseVersion).toBe(5);
    expect(channel.datasetId).toBe("fddm");
  });

  it("parses the real manifest document", () => {
    const manifest = manifestSchema.parse(readJson("manifest.json"));
    expect(manifest.recordCount).toBe(609);
    expect(manifest.activeRecordCount).toBe(609);
    expect(manifest.stateSha256).toBe(
      "973bb04cfc22b84a50a905f8da034fb49462125896d174a80a9f9eb810246045",
    );
  });

  it("rejects unknown protocol versions", () => {
    const doc = { ...readJson("latest.json"), protocolVersion: 4 };
    expect(() => channelSchema.parse(doc)).toThrow();
  });
});

describe("record schemas", () => {
  const base = {
    schemaVersion: 1,
    id: "16971286-a372-577c-9979-08dbdd8cef45",
    kind: "event",
    revision: 5,
    updatedAt: "2026-11-30T15:02:45.053Z",
    sources: [
      { sourceId: "2b45e5cf-d296-5b9c-bdfb-7ed10610a876", locator: "sheet=000001; key=test", fields: ["/data"] },
    ],
    data: {
      title: "房东的猫“关于彻夜不眠的事情”年度巡演（长春站）",
      artistIds: ["1ca4258d-4ec2-56a0-a2a0-d32eb9caaf78"],
      performanceType: "concert",
      originalType: "EP巡演",
      status: "unknown",
      time: { date: "2022-07-29", startsAt: null, timeZone: null },
      location: {
        mode: "physical",
        countryCode: null,
        region: "吉林",
        city: "长春",
        venue: "GIGO演艺广场",
        address: "长春",
        coordinates: null,
        mapUrl: null,
      },
      setlistStatus: "partial",
      setlist: [
        {
          id: "49307814-94f9-5696-b157-decd1cfc3a2e",
          position: 1,
          section: "main",
          performerIds: ["1ca4258d-4ec2-56a0-a2a0-d32eb9caaf78"],
          parts: [{ songId: null, title: "一则废话", recordingId: null }],
          note: null,
        },
      ],
      links: [
        {
          label: "【房东的猫】2022.7.29 关于彻夜不眠的事情 全国巡演长春站",
          url: "https://www.bilibili.com/video/BV1Md4y1T7VW/",
          kind: "other",
        },
      ],
    },
  };

  it("parses a real event record shell", () => {
    expect(recordShellSchema.safeParse(base).success).toBe(true);
    expect(eventRecordSchema.safeParse(base).success).toBe(true);
  });

  it("rejects non-https links", () => {
    const doc = structuredClone(base);
    (doc.data.links as Array<{ url: string }>)[0]!.url = "http://example.com";
    expect(eventRecordSchema.safeParse(doc).success).toBe(false);
  });
});
