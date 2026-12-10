import { describe, expect, it } from "vitest";
import { sha256Hex } from "../crypto";

describe("sha256Hex", () => {
  it("matches the NIST vector for 'abc'", async () => {
    const hex = await sha256Hex(new TextEncoder().encode("abc"));
    expect(hex).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});
