import {
  recordShellSchema,
  type DeltaDescriptor,
  type PublicRecord,
  type ReleaseManifest,
} from "@nexttimeplayer/shared";

export interface LocalState {
  releaseVersion: number | null;
  stateSha256: string | null;
}

export type SyncPlan =
  | { kind: "up-to-date" }
  | { kind: "delta"; delta: DeltaDescriptor }
  | { kind: "snapshot" };

export function pickPlan(manifest: ReleaseManifest, local: LocalState): SyncPlan {
  if (local.releaseVersion === manifest.releaseVersion && local.stateSha256 === manifest.stateSha256) {
    return { kind: "up-to-date" };
  }
  if (local.releaseVersion !== null && local.stateSha256 !== null) {
    const delta = manifest.deltas.find(
      (d) => d.fromVersion === local.releaseVersion && d.fromStateSha256 === local.stateSha256,
    );
    if (delta) return { kind: "delta", delta };
  }
  return { kind: "snapshot" };
}

export function validateRows(rows: unknown[]): PublicRecord[] {
  return rows.map((row, index) => {
    const parsed = recordShellSchema.safeParse(row);
    if (!parsed.success) {
      throw new Error(`invalid record at row ${index + 1}: ${parsed.error.issues[0]?.message ?? "unknown"}`);
    }
    return parsed.data;
  });
}

export function assertSnapshotRows(rows: PublicRecord[], manifest: ReleaseManifest): void {
  if (rows.length !== manifest.recordCount) {
    throw new Error(`recordCount mismatch: expected ${manifest.recordCount}, got ${rows.length}`);
  }
  const active = rows.filter((r) => r.kind !== "tombstone").length;
  if (active !== manifest.activeRecordCount) {
    throw new Error(`activeRecordCount mismatch: expected ${manifest.activeRecordCount}, got ${active}`);
  }
}

export function assertDeltaRows(rows: PublicRecord[], delta: DeltaDescriptor): void {
  if (rows.length !== delta.changedRecordCount) {
    throw new Error(`delta count mismatch: expected ${delta.changedRecordCount}, got ${rows.length}`);
  }
}

export function mergeRows(base: PublicRecord[], rows: PublicRecord[]): PublicRecord[] {
  const map = new Map(base.map((r) => [r.id, r] as const));
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error(`duplicate record id in delta: ${row.id}`);
    seen.add(row.id);
    map.set(row.id, row);
  }
  return [...map.values()];
}
