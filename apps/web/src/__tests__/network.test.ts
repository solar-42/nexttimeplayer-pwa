import { describe, expect, it } from "vitest";
import { isWifiLike } from "../lib/network";

describe("isWifiLike", () => {
  it("treats unknown network information as Wi-Fi-like", () => {
    expect(isWifiLike(null)).toBe(true);
    expect(isWifiLike({})).toBe(true);
  });

  it("honors an explicit connection type", () => {
    expect(isWifiLike({ type: "wifi" })).toBe(true);
    expect(isWifiLike({ type: "cellular" })).toBe(false);
  });

  it("wins over saveData when a type is known", () => {
    expect(isWifiLike({ type: "wifi", saveData: true })).toBe(false);
  });

  it("treats saveData without a type as not Wi-Fi-like", () => {
    expect(isWifiLike({ saveData: true })).toBe(false);
  });
});
