import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { UpdateBanner } from "../components/UpdateBanner";
import { setupServiceWorker } from "../lib/pwa";

vi.mock("../lib/pwa", () => ({ setupServiceWorker: vi.fn() }));

describe("UpdateBanner", () => {
  it("shows the refresh banner only after an update is ready and applies it on click", async () => {
    let trigger: () => void = () => undefined;
    const applyUpdate = vi.fn();
    vi.mocked(setupServiceWorker).mockImplementation((options) => {
      trigger = options.onUpdateReady;
      return { applyUpdate, dispose: vi.fn() };
    });
    render(<UpdateBanner />);
    expect(screen.queryByText(/有新版本/)).toBeNull();
    act(() => trigger());
    expect(await screen.findByText(/有新版本/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "点击刷新" }));
    expect(applyUpdate).toHaveBeenCalledTimes(1);
  });

  it("dismisses the banner without applying the update", async () => {
    let trigger: () => void = () => undefined;
    const applyUpdate = vi.fn();
    vi.mocked(setupServiceWorker).mockImplementation((options) => {
      trigger = options.onUpdateReady;
      return { applyUpdate, dispose: vi.fn() };
    });
    render(<UpdateBanner />);
    act(() => trigger());
    await userEvent.click(await screen.findByRole("button", { name: "关闭更新提示" }));
    expect(screen.queryByText(/有新版本/)).toBeNull();
    expect(applyUpdate).not.toHaveBeenCalled();
  });
});
