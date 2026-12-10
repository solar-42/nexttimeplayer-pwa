import { describe, expect, it } from "vitest";
import { coverColors, coverDataUrl } from "../lib/cover";

describe("cover", () => {
  it("derives stable gradient colors from the event id", () => {
    expect(coverColors("11111111-1111-4111-8111-111111111111")).toEqual(
      coverColors("11111111-1111-4111-8111-111111111111"),
    );
    const samples = Array.from({ length: 12 }, (_, i) => coverColors(`event-${i}`)[0]);
    expect(new Set(samples).size).toBeGreaterThan(1);
    for (const color of samples) expect(color).toMatch(/^hsl\(/);
  });

  it("returns an empty data url when canvas is unavailable", () => {
    expect(coverDataUrl("event-x")).toBe("");
  });
});
