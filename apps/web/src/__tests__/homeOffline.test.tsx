import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useCatalogStore } from "../lib/catalogStore";
import { HomePage } from "../routes/HomePage";

beforeEach(() => {
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  localStorage.clear();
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

describe("HomePage 标题与安装横幅", () => {
  it("页面标题统一为「首页」，品牌名由外壳品牌头承担", () => {
    render(<HomePage />);
    expect(screen.getByRole("heading", { name: "首页" })).toBeInTheDocument();
    expect(screen.queryByText("NextTimePlayer")).toBeNull();
  });

  it("安装横幅随首页内容区渲染，不再由全局 chrome 展示", async () => {
    render(<HomePage />);
    expect(screen.queryByText("安装到桌面，离线也能听现场录音")).toBeNull();
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.defineProperty(event, "prompt", { value: async () => undefined });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(await screen.findByText("安装到桌面，离线也能听现场录音")).toBeInTheDocument();
  });
});
