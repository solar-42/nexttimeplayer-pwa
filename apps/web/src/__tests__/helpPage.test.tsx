import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { HelpPage } from "../routes/HelpPage";

function renderHelp() {
  return render(
    <MemoryRouter>
      <HelpPage />
    </MemoryRouter>,
  );
}

describe("HelpPage 使用说明", () => {
  it("explains adding to home screen on iPhone and Android", () => {
    renderHelp();
    expect(screen.getByRole("heading", { name: "使用说明" })).toBeInTheDocument();
    expect(screen.getAllByText(/添加到主屏幕/).length).toBeGreaterThan(0);
    expect(screen.getByText(/iPhone \/ iPad（Safari）/)).toBeInTheDocument();
    expect(screen.getByText(/Android（Chrome）/)).toBeInTheDocument();
    expect(screen.getAllByText(/安装应用/).length).toBeGreaterThan(0);
  });

  it("explains the WeChat in-app browser workaround", () => {
    renderHelp();
    expect(screen.getByText(/微信内置浏览器无法直接安装/)).toBeInTheDocument();
    expect(screen.getAllByText(/在浏览器打开/).length).toBeGreaterThan(0);
  });

  it("explains desktop PWA installation and links back to settings", () => {
    renderHelp();
    expect(screen.getByText(/桌面浏览器：安装应用/)).toBeInTheDocument();
    expect(screen.getByText(/Chrome \/ Edge/)).toBeInTheDocument();
    expect(screen.getByText(/添加到程序坞/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /设置/ })).toHaveAttribute("href", "/settings");
  });
});
