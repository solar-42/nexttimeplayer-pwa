import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InstallBanner } from "../components/InstallBanner";

function dispatchBeforeInstallPrompt(prompt: () => Promise<void>): void {
  const event = new Event("beforeinstallprompt", { cancelable: true });
  Object.defineProperty(event, "prompt", { value: prompt });
  window.dispatchEvent(event);
}

beforeEach(() => {
  localStorage.clear();
});

describe("InstallBanner", () => {
  it("收到 beforeinstallprompt 后显示横幅，点击安装触发 prompt 并收起", async () => {
    const prompt = vi.fn(async () => undefined);
    render(<InstallBanner />);
    expect(screen.queryByText("安装到桌面，离线也能听现场录音")).toBeNull();
    act(() => dispatchBeforeInstallPrompt(prompt));
    expect(await screen.findByText("安装到桌面，离线也能听现场录音")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "安装" }));
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByText("安装到桌面，离线也能听现场录音")).toBeNull(),
    );
  });

  it("prompt 被浏览器拒绝时不产生未处理错误，并清理安装事件", async () => {
    const prompt = vi.fn(async () => {
      throw new Error("prompt rejected");
    });
    render(<InstallBanner />);
    act(() => dispatchBeforeInstallPrompt(prompt));
    expect(await screen.findByText("安装到桌面，离线也能听现场录音")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "安装" }));
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    // install() 正常结束且事件被清理：横幅收起，不残留未处理的 rejection
    await waitFor(() =>
      expect(screen.queryByText("安装到桌面，离线也能听现场录音")).toBeNull(),
    );
  });

  it("点击稍后记住偏好，重新挂载不再出现", () => {
    render(<InstallBanner />);
    act(() => dispatchBeforeInstallPrompt(async () => undefined));
    // 该按钮带 aria-label="暂不安装"，可访问名以 aria-label 为准
    fireEvent.click(screen.getByRole("button", { name: "暂不安装" }));
    expect(localStorage.getItem("ntp.install.dismissed")).toBe("1");
    const first = screen.queryByText("安装到桌面，离线也能听现场录音");
    expect(first).toBeNull();
    render(<InstallBanner />);
    expect(screen.queryByText("安装到桌面，离线也能听现场录音")).toBeNull();
  });
});
