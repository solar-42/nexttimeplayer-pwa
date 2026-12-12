import { describe, expect, it } from "vitest";
import { dedupeManifest } from "../sw/manifest";

describe("dedupeManifest", () => {
  it("removes duplicate urls keeping the first entry", () => {
    const entries = [
      { url: "icons/icon-192.png", revision: "a" },
      { url: "assets/index.js", revision: null },
      { url: "icons/icon-192.png", revision: "b" },
    ];
    expect(dedupeManifest(entries)).toEqual([
      { url: "icons/icon-192.png", revision: "a" },
      { url: "assets/index.js", revision: null },
    ]);
  });

  it("keeps distinct entries in their original order", () => {
    const entries = [
      { url: "index.html", revision: "r1" },
      { url: "icons/icon-512.png", revision: "r2" },
      { url: "assets/index.css", revision: null },
    ];
    expect(dedupeManifest(entries)).toEqual(entries);
  });

  it("returns an empty array unchanged", () => {
    expect(dedupeManifest([])).toEqual([]);
  });
});
