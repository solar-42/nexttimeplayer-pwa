import {
  DATASET_ID,
  SYNC_CHECK_INTERVAL_MS,
  type PublicRecord,
} from "@nexttimeplayer/shared";
import {
  assertDeltaRows,
  assertSnapshotRows,
  gunzip,
  mergeRows,
  parseNdjson,
  pickPlan,
  stateHash,
  validateRows,
  verifyBytes,
} from "@nexttimeplayer/sync";
import Dexie from "dexie";
import { catalogApi } from "./api";
import { db, getSyncMeta, type SyncMeta } from "./db";

export interface SyncOutcome {
  status: "up-to-date" | "updated" | "error" | "throttled";
  releaseVersion: number | null;
  error?: string;
}

let inFlight: Promise<SyncOutcome> | null = null;

export function syncNow(opts: { force?: boolean } = {}): Promise<SyncOutcome> {
  if (inFlight) return inFlight;
  inFlight = doSync(opts).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function applyStagedRows(
  rows: PublicRecord[],
  meta: SyncMeta,
  releaseVersion: number,
  stateSha: string,
): Promise<void> {
  await db.transaction("rw", db.staging, async () => {
    await db.staging.clear();
    await db.staging.bulkPut(rows);
  });
  await db.transaction("rw", db.records, db.staging, db.syncMeta, async () => {
    const staged = await db.staging.toArray();
    const stagedHash = await Dexie.waitFor(stateHash(staged));
    if (stagedHash !== stateSha) {
      throw new Error(`staging modified concurrently: expected ${stateSha}, got ${stagedHash}`);
    }
    await db.records.clear();
    await db.records.bulkPut(staged);
    await db.staging.clear();
    await db.syncMeta.put({
      ...meta,
      datasetId: DATASET_ID,
      releaseVersion,
      stateSha256: stateSha,
      lastSyncedAt: Date.now(),
      lastCheckedAt: Date.now(),
      lastError: null,
    });
  });
}

function decodeRows(plain: Uint8Array): PublicRecord[] {
  return validateRows(parseNdjson(new TextDecoder().decode(plain)));
}

type ManifestLike = Parameters<typeof pickPlan>[0];

async function loadSnapshotRows(manifest: ManifestLike): Promise<PublicRecord[]> {
  const gz = await catalogApi.snapshot(manifest.snapshot.sha256);
  await verifyBytes(gz, manifest.snapshot);
  const rows = decodeRows(await gunzip(gz));
  assertSnapshotRows(rows, manifest);
  return rows;
}

async function doSync({ force }: { force?: boolean }): Promise<SyncOutcome> {
  const meta = await getSyncMeta();
  const now = Date.now();
  if (!force && meta.lastCheckedAt !== null && now - meta.lastCheckedAt < SYNC_CHECK_INTERVAL_MS) {
    return { status: "throttled", releaseVersion: meta.releaseVersion };
  }
  try {
    const channel = await catalogApi.latest();
    if (meta.releaseVersion === channel.releaseVersion && meta.stateSha256 !== null) {
      await db.syncMeta.put({ ...meta, lastCheckedAt: now, lastError: null });
      return { status: "up-to-date", releaseVersion: channel.releaseVersion };
    }
    const { bytes: manifestBytes, manifest } = await catalogApi.manifest();
    await verifyBytes(manifestBytes, channel.manifest);

    const plan = pickPlan(manifest, {
      releaseVersion: meta.releaseVersion,
      stateSha256: meta.stateSha256,
    });

    if (plan.kind === "up-to-date") {
      await db.syncMeta.put({ ...meta, lastCheckedAt: now, lastError: null });
      return { status: "up-to-date", releaseVersion: manifest.releaseVersion };
    }

    let rows: PublicRecord[];
    let computed: string;
    if (plan.kind === "delta") {
      const base = await db.records.toArray();
      const gz = await catalogApi.delta(plan.delta.fromVersion, plan.delta.file.sha256);
      await verifyBytes(gz, plan.delta.file);
      const deltaRows = decodeRows(await gunzip(gz));
      assertDeltaRows(deltaRows, plan.delta);
      rows = mergeRows(base, deltaRows);
      computed = await stateHash(rows);
      if (computed !== manifest.stateSha256) {
        // 本地基座可能已损坏（并发写坏等），增量必然复现同一错配；降级全量快照自愈一次
        rows = await loadSnapshotRows(manifest);
        computed = await stateHash(rows);
      }
    } else {
      rows = await loadSnapshotRows(manifest);
      computed = await stateHash(rows);
    }
    if (computed !== manifest.stateSha256) {
      throw new Error(`state hash mismatch: expected ${manifest.stateSha256}, got ${computed}`);
    }
    await applyStagedRows(rows, meta, manifest.releaseVersion, computed);
    return { status: "updated", releaseVersion: manifest.releaseVersion };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const current = await getSyncMeta().catch(() => meta);
    await db.syncMeta.put({ ...current, lastCheckedAt: now, lastError: message });
    return { status: "error", releaseVersion: current.releaseVersion, error: message };
  }
}
