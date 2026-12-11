import { describe, expect, it } from "vitest";
import { diffLines, fieldLabel } from "../lib/contribution/diff";

describe("diffLines", () => {
  it("returns same lines for equal values", () => {
    expect(diffLines("a\nb", "a\nb").map((line) => line.type)).toEqual(["same", "same"]);
  });

  it("marks removed and added lines around the change", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc")).toEqual([
      { type: "same", text: "a" },
      { type: "removed", text: "b" },
      { type: "added", text: "x" },
      { type: "same", text: "c" },
    ]);
  });

  it("handles null as empty text", () => {
    expect(diffLines(null, "新值")).toEqual([{ type: "added", text: "新值" }]);
    expect(diffLines("旧值", null)).toEqual([{ type: "removed", text: "旧值" }]);
  });
});

describe("fieldLabel", () => {
  it("maps known paths and passes through unknown ones", () => {
    expect(fieldLabel("/data/location/city")).toBe("城市");
    expect(fieldLabel("/custom")).toBe("/custom");
  });
});
