import canonicalize from "canonicalize";
import { sha256Hex, type PublicRecord } from "@nexttimeplayer/shared";

const encoder = new TextEncoder();

export function canonicalizeRecord(value: unknown): string {
  const out = canonicalize(value);
  if (out === undefined) throw new Error("JCS canonicalization returned undefined");
  return out;
}

export function recordHash(record: unknown): Promise<string> {
  return sha256Hex(encoder.encode(canonicalizeRecord(record)));
}

export async function stateHash(records: PublicRecord[]): Promise<string> {
  const sorted = [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const lines = await Promise.all(
    sorted.map(async (r) => `${r.id}\t${await recordHash(r)}\n`),
  );
  return sha256Hex(encoder.encode(lines.join("")));
}
