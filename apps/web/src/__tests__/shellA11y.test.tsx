import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { Shell } from "../components/Shell";

describe("Shell 无障碍地标", () => {
  it("提供 main 地标、命名导航与跳转链接", () => {
    render(
      <MemoryRouter>
        <Shell>
          <p>页面内容</p>
        </Shell>
      </MemoryRouter>,
    );
    const main = screen.getByRole("main");
    expect(main).toHaveTextContent("页面内容");
    expect(main).toHaveAttribute("id", "main-content");
    expect(screen.getByRole("navigation", { name: "主导航" })).toBeInTheDocument();
    const skip = screen.getByRole("link", { name: "跳到主要内容" });
    expect(skip).toHaveAttribute("href", "#main-content");
  });
});
