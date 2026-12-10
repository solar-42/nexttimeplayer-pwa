import { sha256Hex, type FileDescriptor } from "@nexttimeplayer/shared";

export async function verifyBytes(bytes: Uint8Array, descriptor: FileDescriptor): Promise<void> {
  if (bytes.byteLength !== descriptor.bytes) {
    throw new Error(`size mismatch: expected ${descriptor.bytes}, got ${bytes.byteLength}`);
  }
  const actual = await sha256Hex(bytes);
  if (actual !== descriptor.sha256) {
    throw new Error(`sha256 mismatch: expected ${descriptor.sha256}, got ${actual}`);
  }
}

export async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function parseNdjson(text: string): unknown[] {
  const rows: unknown[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line.trim().length === 0) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      throw new Error(`invalid NDJSON at line ${i + 1}`);
    }
  }
  return rows;
}
