import { sha256Hex, type PublicRecord } from "@nexttimeplayer/shared";
import { stateHash } from "@nexttimeplayer/sync";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalogApi } from "../lib/api";
import { db } from "../lib/db";

const encoder = new TextEncoder();

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function rec(id: string, revision: number): PublicRecord {
  return {
    schemaVersion: 1,
    id,
    kind: "event",
    revision,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title: `演出 ${revision}`,
      artistIds: [],
      performanceType: "concert",
      originalType: "巡演",
      status: "unknown",
      time: { date: "2024-01-01" },
      location: { mode: "physical", city: "北京", region: "北京", venue: "MAO", address: null },
      setlistStatus: "unknown",
      setlist: [],
      links: [],
    },
  };
}

const idA = "11111111-1111-4111-8111-111111111111";
const idB = "22222222-2222-4222-8222-222222222222";
const idC = "33333333-3333-4333-8333-333333333333";

interface FakeRelease {
  channel: unknown;
  manifest: unknown;
  manifestBytes: Uint8Array;
  snapshotGz: Uint8Array;
  deltas: Record<number, Uint8Array>;
}

async function buildRelease(
  version: number,
  records: PublicRecord[],
  previous?: { version: number; records: PublicRecord[] },
): Promise<FakeRelease> {
  const ndjson = records.map((r) => JSON.stringify(r)).join("\n") + "\n";
  const snapshotGz = await gzip(ndjson);
  const sha = await stateHash(records);
  const deltas: Record<number, Uint8Array> = {};
  const deltaDescs: unknown[] = [];
  if (previous) {
    const changed = records.filter((r) => {
      const old = previous.records.find((p) => p.id === r.id);
      return !old || old.revision !== r.revision;
    });
    const deltaGz = await gzip(changed.map((r) => JSON.stringify(r)).join("\n") + "\n");
    deltas[previous.version] = deltaGz;
    deltaDescs.push({
      fromVersion: previous.version,
      fromStateSha256: await stateHash(previous.records),
      changedRecordCount: changed.length,
      file: { path: "x", bytes: deltaGz.byteLength, sha256: await sha256Hex(deltaGz) },
    });
  }
  const manifest = {
    documentType: "manifest",
    protocolVersion: 3,
    recordSchemaVersion: 1,
    datasetId: "fddm",
    releaseVersion: version,
    previousReleaseVersion: previous?.version ?? null,
    sourceCommit: "1".repeat(40),
    publishedAt: "2026-12-05T00:00:00.000Z",
    summary: "test release",
    stateSha256: sha,
    recordCount: records.length,
    activeRecordCount: records.length,
    snapshot: {
      path: "x",
      bytes: snapshotGz.byteLength,
      sha256: await sha256Hex(snapshotGz),
      uncompressedBytes: encoder.encode(ndjson).byteLength,
    },
    deltas: deltaDescs,
    media: { fileCount: 0, totalBytes: 0 },
  };
  const manifestBytes = encoder.encode(JSON.stringify(manifest));
  const channel = {
    datasetId: "fddm",
    documentType: "channel",
    manifest: { path: "x", bytes: manifestBytes.byteLength, sha256: await sha256Hex(manifestBytes) },
    protocolVersion: 3,
    releaseVersion: version,
  };
  return { channel, manifest, manifestBytes, snapshotGz, deltas };
}

const state = { release: null as FakeRelease | null };

vi.mock("../lib/api", () => ({
  catalogApi: {
    latest: vi.fn(async () => state.release!.channel),
    manifest: vi.fn(async () => ({ bytes: state.release!.manifestBytes, manifest: state.release!.manifest })),
    snapshot: vi.fn(async () => state.release!.snapshotGz!),
    delta: vi.fn(async (from: number) => state.release!.deltas[from]!),
  },
}));

const { syncNow } = await import("../lib/sync");

beforeEach(async () => {
  await db.records.clear();
  await db.staging.clear();
  await db.syncMeta.clear();
});

describe("syncNow", () => {
  it("applies a fresh snapshot into records", async () => {
    state.release = await buildRelease(1, [rec(idA, 1), rec(idB, 1)]);
    const outcome = await syncNow({ force: true });
    expect(outcome.status).toBe("updated");
    expect(await db.records.count()).toBe(2);
    const meta = await db.syncMeta.get(1);
    expect(meta?.releaseVersion).toBe(1);
  });

  it("throttles within 30 minutes unless forced", async () => {
    state.release = await buildRelease(1, [rec(idA, 1)]);
    await syncNow({ force: true });
    const second = await syncNow();
    expect(second.status).toBe("throttled");
  });

  it("applies a delta when base version and hash match", async () => {
    const v1Records = [rec(idA, 1), rec(idB, 1)];
    state.release = await buildRelease(1, v1Records);
    await syncNow({ force: true });

    const v2Records = [rec(idA, 1), rec(idB, 2)];
    state.release = await buildRelease(2, v2Records, { version: 1, records: v1Records });
    const outcome = await syncNow({ force: true });
    expect(outcome.status).toBe("updated");
    expect(outcome.releaseVersion).toBe(2);
    expect((await db.records.get(idB))?.revision).toBe(2);
  });

  it("keeps old data when the download fails verification", async () => {
    const v1Records = [rec(idA, 1)];
    state.release = await buildRelease(1, v1Records);
    await syncNow({ force: true });

    const v2 = await buildRelease(2, [rec(idA, 2), rec(idB, 1)]);
    v2.snapshotGz = new Uint8Array([0, 1, 2, 3, 4]);
    state.release = v2;
    const outcome = await syncNow({ force: true });
    expect(outcome.status).toBe("error");
    expect(await db.records.count()).toBe(1);
    expect((await db.records.get(idA))?.revision).toBe(1);
    expect((await db.syncMeta.get(1))?.lastError).toContain("size mismatch");
  });

  it("reports up-to-date without downloading when versions match", async () => {
    state.release = await buildRelease(1, [rec(idA, 1)]);
    await syncNow({ force: true });
    vi.mocked(catalogApi.latest).mockClear();
    vi.mocked(catalogApi.manifest).mockClear();
    const again = await syncNow({ force: true });
    expect(again.status).toBe("up-to-date");
    expect(catalogApi.latest).toHaveBeenCalledTimes(1);
    expect(catalogApi.manifest).not.toHaveBeenCalled();
  });

  it("self-heals a corrupted local base via snapshot fallback", async () => {
    const v1Records = [rec(idA, 1), rec(idB, 1), rec(idC, 1)];
    state.release = await buildRelease(1, v1Records);
    await syncNow({ force: true });

    await db.records.put(rec(idC, 99)); // 本地基座损坏，且该记录不在 v2 增量内

    const v2Records = [rec(idA, 2), rec(idB, 1), rec(idC, 1)];
    state.release = await buildRelease(2, v2Records, { version: 1, records: v1Records });
    const outcome = await syncNow({ force: true });

    expect(outcome.status).toBe("updated");
    expect(outcome.releaseVersion).toBe(2);
    expect((await db.records.get(idA))?.revision).toBe(2);
    expect((await db.records.get(idC))?.revision).toBe(1);
    expect((await db.syncMeta.get(1))?.lastError).toBeNull();
  });
});
