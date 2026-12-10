import { describe, expect, it } from "vitest";
import { parseRangeHeader } from "../sw/range";

describe("parseRangeHeader", () => {
  it("returns null without a range header", () => {
    expect(parseRangeHeader(null, 1000)).toBeNull();
  });

  it("parses an explicit byte range", () => {
    expect(parseRangeHeader("bytes=0-2", 1000)).toEqual({ start: 0, end: 2 });
  });

  it("parses an open-ended range", () => {
    expect(parseRangeHeader("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
  });

  it("parses a suffix range", () => {
    expect(parseRangeHeader("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
  });

  it("clamps an end beyond the resource size", () => {
    expect(parseRangeHeader("bytes=950-2000", 1000)).toEqual({ start: 950, end: 999 });
  });

  it("marks a start beyond the resource size unsatisfiable", () => {
    expect(parseRangeHeader("bytes=1000-", 1000)).toBe("unsatisfiable");
    expect(parseRangeHeader("bytes=5-2", 1000)).toBe("unsatisfiable");
  });

  it("serves the full body for multi-range and unparsable headers", () => {
    expect(parseRangeHeader("bytes=0-1,5-6", 1000)).toBeNull();
    expect(parseRangeHeader("items=0-1", 1000)).toBeNull();
  });
});
