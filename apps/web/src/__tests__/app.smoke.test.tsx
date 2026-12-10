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
    expect(screen.getByRole("link", { name: "NextTimePlayer" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "全部演出" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "设置" })).toBeInTheDocument();
    expect(await screen.findByLabelText("搜索演出")).toBeInTheDocument();
  });
});
