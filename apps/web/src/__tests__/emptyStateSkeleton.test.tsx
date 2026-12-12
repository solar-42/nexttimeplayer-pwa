import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EmptyState } from "../components/EmptyState";
import { EventListSkeleton } from "../components/Skeleton";

describe("M7 empty and skeleton states", () => {
  it("renders the empty state without a bordered card", () => {
    const { container } = render(<EmptyState title="没有匹配的演出" hint="换个关键词试试" />);
    expect(screen.getByText("没有匹配的演出")).toBeInTheDocument();
    expect(screen.getByText("换个关键词试试").className).toContain("text-subhead");
    const icon = container.querySelector("svg");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(container.firstElementChild?.className ?? "").not.toContain("border");
  });

  it("keeps the loading status and row-shaped placeholders", () => {
    const { container } = render(<EventListSkeleton rows={2} />);
    expect(screen.getByRole("status")).toHaveTextContent("正在加载资料库…");
    expect(container.querySelectorAll(".rounded-card.bg-surface").length).toBeGreaterThan(0);
  });
});
