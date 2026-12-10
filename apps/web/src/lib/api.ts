import {
  channelSchema,
  manifestSchema,
  type ReleaseChannel,
  type ReleaseManifest,
} from "@nexttimeplayer/shared";

async function fetchBytes(path: string): Promise<Uint8Array> {
  const res = await fetch(path, { headers: { Accept: "*/*" } });
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export const catalogApi = {
  async latest(): Promise<ReleaseChannel> {
    const res = await fetch("/api/catalog/latest", { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`latest -> HTTP ${res.status}`);
    return channelSchema.parse(await res.json());
  },

  async manifest(): Promise<{ bytes: Uint8Array; manifest: ReleaseManifest }> {
    const bytes = await fetchBytes("/api/catalog/manifest");
    const manifest = manifestSchema.parse(JSON.parse(new TextDecoder().decode(bytes)));
    return { bytes, manifest };
  },

  snapshot(sha256: string): Promise<Uint8Array> {
    return fetchBytes(`/api/catalog/snapshot?sha256=${sha256}`);
  },

  delta(fromVersion: number, sha256: string): Promise<Uint8Array> {
    return fetchBytes(`/api/catalog/delta?from=${fromVersion}&sha256=${sha256}`);
  },
};
