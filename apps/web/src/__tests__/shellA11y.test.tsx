import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AppChrome } from "../app/AppChrome";

describe("AppChrome 无障碍地标", () => {
  it("提供 main 地标、命名导航与跳转链接", () => {
    render(
      <MemoryRouter>
        <AppChrome>
          <p>页面内容</p>
        </AppChrome>
      </MemoryRouter>,
    );
    const main = screen.getByRole("main");
    expect(main).toHaveTextContent("页面内容");
    expect(main).toHaveAttribute("id", "main-content");
    // tabIndex=-1：main 不进入 Tab 序，但可被跳转链接编程聚焦
    expect(main).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("navigation", { name: "主导航" })).toBeInTheDocument();
    const skip = screen.getByRole("link", { name: "跳到主要内容" });
    expect(skip).toHaveAttribute("href", "#main-content");
  });

  it("点击跳转链接后焦点移动到 main", () => {
    render(
      <MemoryRouter>
        <AppChrome>
          <p>页面内容</p>
        </AppChrome>
      </MemoryRouter>,
    );
    const main = screen.getByRole("main");
    fireEvent.click(screen.getByRole("link", { name: "跳到主要内容" }));
    expect(document.activeElement).toBe(main);
  });
});
