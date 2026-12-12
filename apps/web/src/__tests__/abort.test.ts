import { describe, expect, it } from "vitest";
import { timeoutSignal } from "../lib/abort";

describe("timeoutSignal", () => {
  it("aborts through the controller fallback when AbortSignal.timeout is unavailable", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, "timeout");
    Object.defineProperty(AbortSignal, "timeout", { configurable: true, writable: true, value: undefined });
    try {
      const signal = timeoutSignal(20);
      expect(signal.aborted).toBe(false);
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(signal.aborted).toBe(true);
    } finally {
      if (descriptor === undefined) {
        Reflect.deleteProperty(AbortSignal, "timeout");
      } else {
        Object.defineProperty(AbortSignal, "timeout", descriptor);
      }
    }
  });

  it("does not abort before the deadline", async () => {
    const signal = timeoutSignal(200);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(signal.aborted).toBe(false);
  });
});
