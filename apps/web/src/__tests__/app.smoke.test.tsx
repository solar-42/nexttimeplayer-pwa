import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AppRoutes } from "../app/App";

describe("app shell", () => {
  it("renders navigation and the home page", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "首页" })).toBeInTheDocument();
    expect(screen.getByText("NextTimePlayer")).toBeInTheDocument();
    for (const name of ["首页", "时间轴", "贡献", "设置"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(await screen.findByLabelText("搜索演出")).toBeInTheDocument();
  });
});
