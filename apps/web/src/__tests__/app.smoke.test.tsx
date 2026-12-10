import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { AppRoutes } from "../app/App";

describe("app shell", () => {
  it("renders navigation and the home placeholder", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "NextTimePlayer" })).toBeInTheDocument();
    expect(screen.getByText("首页")).toBeInTheDocument();
  });
});
