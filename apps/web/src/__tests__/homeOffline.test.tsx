import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useCatalogStore } from "../lib/catalogStore";
import { HomePage } from "../routes/HomePage";

beforeEach(() => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  useCatalogStore.setState({ ready: true, events: [] });
});

describe("HomePage 离线首屏", () => {
  it("shows the offline sync guidance instead of an empty library", () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    render(<HomePage />);
    expect(screen.getByText("需要联网完成资料同步")).toBeInTheDocument();
  });

  it("keeps the regular empty state when online", () => {
    render(<HomePage />);
    expect(screen.getByText("资料库为空")).toBeInTheDocument();
  });
});
