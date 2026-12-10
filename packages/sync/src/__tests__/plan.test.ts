import { describe, expect, it } from "vitest";
import type { DeltaDescriptor, PublicRecord, ReleaseManifest } from "@nexttimeplayer/shared";
import { assertDeltaRows, mergeRows, pickPlan } from "../plan";
import { stateHash } from "../hash";

const manifestStub = {
  releaseVersion: 5,
  stateSha256: "a".repeat(64),
  deltas: [
    {
      fromVersion: 4,
      fromStateSha256: "b".repeat(64),
      changedRecordCount: 1,
      file: { path: "x", bytes: 1, sha256: "c".repeat(64) },
    },
  ],
} as unknown as ReleaseManifest;

function rec(id: string, revision: number, kind: PublicRecord["kind"] = "event"): PublicRecord {
  return {
    schemaVersion: 1,
    id,
    kind,
    revision,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: { revisionMarker: revision },
  };
}

describe("pickPlan", () => {
  it("is up-to-date when version and hash both match", () => {
    expect(pickPlan(manifestStub, { releaseVersion: 5, stateSha256: "a".repeat(64) })).toEqual({
      kind: "up-to-date",
    });
  });

  it("chooses the delta when base version and base hash both match", () => {
    const plan = pickPlan(manifestStub, { releaseVersion: 4, stateSha256: "b".repeat(64) });
    expect(plan.kind).toBe("delta");
    if (plan.kind === "delta") expect(plan.delta.fromVersion).toBe(4);
  });

  it("falls back to snapshot on hash mismatch", () => {
    expect(pickPlan(manifestStub, { releaseVersion: 4, stateSha256: "f".repeat(64) }).kind).toBe("snapshot");
  });

  it("falls back to snapshot for a fresh client", () => {
    expect(pickPlan(manifestStub, { releaseVersion: null, stateSha256: null }).kind).toBe("snapshot");
  });
});

describe("mergeRows", () => {
  const a = rec("11111111-1111-4111-8111-111111111111", 1);
  const b = rec("22222222-2222-4222-8222-222222222222", 1);
  const b2 = rec("22222222-2222-4222-8222-222222222222", 2);
  const tomb = rec("33333333-3333-4333-8333-333333333333", 1, "tombstone");

  it("upserts rows by id and keeps tombstones as records", () => {
    const merged = mergeRows([a, b], [b2, tomb]);
    expect(merged).toHaveLength(3);
    expect(merged.find((r) => r.id === b.id)?.revision).toBe(2);
  });

  it("is stable when replaying a delta onto its own result", async () => {
    const merged = mergeRows([a, b], [b2]);
    expect(await stateHash(merged)).toBe(await stateHash(mergeRows(merged, [b2])));
  });

  it("rejects duplicate ids inside one delta", () => {
    expect(() => mergeRows([a], [b, b2, b2])).toThrow(/duplicate record id/);
  });

  it("assertDeltaRows enforces changedRecordCount", () => {
    const delta = manifestStub.deltas[0] as DeltaDescriptor;
    expect(() => assertDeltaRows([b2, tomb], delta)).toThrow(/delta count mismatch/);
    expect(() => assertDeltaRows([b2], delta)).not.toThrow();
  });
});
