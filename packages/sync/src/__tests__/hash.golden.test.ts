import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { manifestSchema, sha256Hex } from "@nexttimeplayer/shared";
import { gunzip, parseNdjson, verifyBytes } from "../bytes";
import { validateRows, assertSnapshotRows } from "../plan";
import { stateHash } from "../hash";

const fixtures = fileURLToPath(new URL("fixtures", import.meta.url));
const manifestBytes = new Uint8Array(readFileSync(join(fixtures, "manifest.json")));
const snapshotBytes = new Uint8Array(readFileSync(join(fixtures, "snapshot.ndjson.gz")));

describe("golden path against catalog-r5", () => {
  it("verifies snapshot bytes against the manifest descriptor", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    await expect(verifyBytes(snapshotBytes, manifest.snapshot)).resolves.toBeUndefined();
  });

  it("recomputes the official state hash bit-for-bit", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    const rows = validateRows(parseNdjson(new TextDecoder().decode(await gunzip(snapshotBytes))));
    assertSnapshotRows(rows, manifest);
    expect(rows).toHaveLength(609);
    await expect(stateHash(rows)).resolves.toBe(manifest.stateSha256);
  });

  it("rejects a tampered byte stream", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    const tampered = new Uint8Array(snapshotBytes);
    tampered[10] = (tampered[10] ?? 0) ^ 0xff;
    await expect(verifyBytes(tampered, manifest.snapshot)).rejects.toThrow();
  });

  it("pins the official r5 release literals", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    expect(manifestBytes.byteLength).toBe(2259);
    expect(snapshotBytes.byteLength).toBe(275449);
    expect(await sha256Hex(snapshotBytes)).toBe(
      "1cbbe746c48e0aedb9ff1e7bb9615af2d79bf279c6436aaab37562b16a21e7bc",
    );
    expect(manifest.stateSha256).toBe(
      "973bb04cfc22b84a50a905f8da034fb49462125896d174a80a9f9eb810246045",
    );
    expect(manifest.recordCount).toBe(609);
  });

  it("rejects a size-mismatched descriptor", async () => {
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(manifestBytes)));
    const wrong = { ...manifest.snapshot, bytes: manifest.snapshot.bytes + 1 };
    await expect(verifyBytes(snapshotBytes, wrong)).rejects.toThrow("size mismatch");
  });
});
