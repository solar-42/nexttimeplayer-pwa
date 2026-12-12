import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { EventRow } from "../components/EventRow";

const event: EventRecord = {
  schemaVersion: 1,
  id: "11111111-1111-4111-8111-111111111111",
  kind: "event",
  revision: 1,
  updatedAt: "2026-01-01T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "concert",
    originalType: "巡演",
    status: "unknown",
    time: { date: "2022-07-29" },
    location: { mode: "physical", city: "长春", region: "吉林", venue: "GIGO演艺广场", address: null },
    setlistStatus: "partial",
    setlist: [],
    links: [],
  },
};

describe("EventRow", () => {
  it("renders a single link row with title, metadata and chevron", () => {
    const { container } = render(
      <MemoryRouter>
        <EventRow event={event} />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: /长春站巡演/ });
    expect(link).toHaveAttribute("href", `/events/${event.id}`);
    expect(screen.getByText("2022.07.29 · 专场 · 长春 · GIGO演艺广场")).toBeInTheDocument();
    expect(screen.getByText("长春站巡演").className).toContain("text-headline");
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("shows a decorative gradient artwork thumbnail matching the cover colors", () => {
    render(
      <MemoryRouter>
        <EventRow event={event} />
      </MemoryRouter>,
    );
    const artwork = screen.getByTestId("event-artwork");
    expect(artwork).toHaveAttribute("aria-hidden", "true");
    expect(artwork.className).toContain("h-11");
    expect(artwork.className).toContain("w-11");
    expect(artwork.style.background).toContain("linear-gradient");
  });
});
