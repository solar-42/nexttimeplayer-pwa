import { describe, expect, it } from "vitest";
import { sha256Hex } from "@nexttimeplayer/shared";
import { createApiApp } from "../catalog";

const channelDoc = JSON.stringify({
  datasetId: "fddm",
  documentType: "channel",
  manifest: { bytes: 10, path: "releases/5/manifest.json", sha256: "0".repeat(64) },
  protocolVersion: 3,
  releaseVersion: 5,
});
const manifestDoc = JSON.stringify({
  documentType: "manifest",
  protocolVersion: 3,
  recordSchemaVersion: 1,
  datasetId: "fddm",
  releaseVersion: 5,
  previousReleaseVersion: 4,
  sourceCommit: "1".repeat(40),
  publishedAt: "2026-12-05T23:37:37.000Z",
  summary: "test",
  stateSha256: "2".repeat(64),
  recordCount: 1,
  activeRecordCount: 1,
  snapshot: { path: "releases/5/snapshot.ndjson.gz", bytes: 3, sha256: "3".repeat(64) },
  deltas: [],
  media: { fileCount: 0, totalBytes: 0 },
});
const snapshotBytes = new Uint8Array([1, 2, 3]);

function makeFetch(handlers: Record<string, () => Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [suffix, handler] of Object.entries(handlers)) {
      if (url.endsWith(suffix)) return handler();
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

describe("catalog mirror", () => {
  it("serves the channel document with CORS", async () => {
    const app = createApiApp({
      fetchUpstream: makeFetch({ "latest.json": () => new Response(channelDoc) }),
    });
    const res = await app.request("/api/catalog/latest");
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(((await res.json()) as { releaseVersion: number }).releaseVersion).toBe(5);
  });

  it("serves the manifest document", async () => {
    const app = createApiApp({
      fetchUpstream: makeFetch({ "manifest.json": () => new Response(manifestDoc) }),
    });
    const res = await app.request("/api/catalog/manifest");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { recordCount: number }).recordCount).toBe(1);
  });

  it("verifies the sha256 query for snapshot downloads", async () => {
    const goodSha = await sha256Hex(snapshotBytes);
    const app = createApiApp({
      fetchUpstream: makeFetch({ "snapshot.ndjson.gz": () => new Response(snapshotBytes) }),
    });
    const ok = await app.request(`/api/catalog/snapshot?sha256=${goodSha}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Cache-Control")).toContain("immutable");

    const bad = await app.request(`/api/catalog/snapshot?sha256=${"f".repeat(64)}`);
    expect(bad.status).toBe(503);
    expect(((await bad.json()) as { error: string }).error).toBe("checksum_mismatch");
  });

  it("maps upstream failures to 502", async () => {
    const app = createApiApp({ fetchUpstream: makeFetch({}) });
    const res = await app.request("/api/catalog/snapshot");
    expect(res.status).toBe(502);
  });

  it("rejects malformed query parameters", async () => {
    const app = createApiApp({ fetchUpstream: makeFetch({}) });
    expect((await app.request("/api/catalog/snapshot?sha256=xyz")).status).toBe(400);
    expect((await app.request("/api/catalog/delta?from=0")).status).toBe(400);
  });

  it("maps non-JSON upstream bodies to 502", async () => {
    const app = createApiApp({
      fetchUpstream: makeFetch({
        "latest.json": () => new Response("not json"),
        "manifest.json": () => new Response("not json"),
      }),
    });
    const latest = await app.request("/api/catalog/latest");
    expect(latest.status).toBe(502);
    expect(((await latest.json()) as { error: string }).error).toBe("invalid_channel");
    const manifest = await app.request("/api/catalog/manifest");
    expect(manifest.status).toBe(502);
    expect(((await manifest.json()) as { error: string }).error).toBe("invalid_manifest");
  });
});
