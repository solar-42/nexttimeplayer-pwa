import { afterEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { TurnstileWidget } from "../components/TurnstileWidget";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  delete window.turnstile;
});

describe("TurnstileWidget", () => {
  it("renders nothing when no site key is configured", () => {
    const { container } = render(<TurnstileWidget onToken={() => {}} />);
    expect(container.querySelector("[data-testid='turnstile-widget']")).toBeNull();
  });

  it("renders the widget and forwards the token callback", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site-key-1");
    const onToken = vi.fn();
    const renderWidget = vi.fn((_element: HTMLElement, options: { callback: (token: string) => void }) => {
      options.callback("turnstile-token");
      return "widget-1";
    });
    window.turnstile = { render: renderWidget, reset: vi.fn(), remove: vi.fn() };
    const { container } = render(<TurnstileWidget onToken={onToken} />);
    await waitFor(() => {
      expect(renderWidget).toHaveBeenCalledTimes(1);
    });
    expect(container.querySelector("[data-testid='turnstile-widget']")).not.toBeNull();
    expect(onToken).toHaveBeenCalledWith("turnstile-token");
  });

  it("removes the widget on unmount", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site-key-1");
    const remove = vi.fn();
    window.turnstile = {
      render: vi.fn(() => "widget-9"),
      reset: vi.fn(),
      remove,
    };
    const { unmount } = render(<TurnstileWidget onToken={() => {}} />);
    await waitFor(() => {
      expect(window.turnstile?.render).toHaveBeenCalled();
    });
    unmount();
    expect(remove).toHaveBeenCalledWith("widget-9");
  });
});
