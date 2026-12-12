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
  it("移动端大标题用产品名，桌面端改用「首页」避免与侧边栏品牌重复", () => {
    const mobile = render(<HomePage />);
    expect(screen.getByText("NextTimePlayer")).toBeInTheDocument();
    mobile.unmount();

    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === "(min-width: 1024px)",
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    try {
      render(<HomePage />);
      expect(screen.getByText("首页")).toBeInTheDocument();
      expect(screen.queryByText("NextTimePlayer")).toBeNull();
    } finally {
      window.matchMedia = original;
    }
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
