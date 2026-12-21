import type { EventRecord } from "@nexttimeplayer/shared";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../lib/db";
import { useCatalogStore } from "../lib/catalogStore";
import { useFavoritesStore } from "../lib/favorites";
import { HomePage } from "../routes/HomePage";

function makeEvent(id: string, title: string, date: string): EventRecord {
  return {
    schemaVersion: 1,
    id,
    kind: "event",
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    sources: [],
    data: {
      title,
      artistIds: [],
      performanceType: "concert",
      originalType: "巡演",
      status: "unknown",
      time: { date },
      location: { mode: "physical", city: "北京", region: "北京", venue: "MAO", address: null },
      setlistStatus: "partial",
      setlist: [],
      links: [],
    },
  };
}

const eventA = makeEvent("11111111-1111-4111-8111-111111111111", "演出一", "2026-01-02");
const eventB = makeEvent("22222222-2222-4222-8222-222222222222", "演出二", "2026-01-01");

beforeEach(async () => {
  await db.favorites.clear();
  useFavoritesStore.setState({ loaded: false, favorites: [] });
  useCatalogStore.setState({ ready: true, events: [eventA, eventB] });
});

describe("favorites store", () => {
  it("toggles favorite on and off with persistence", async () => {
    await useFavoritesStore.getState().toggle(eventA.id);
    expect(useFavoritesStore.getState().favorites.map((f) => f.eventId)).toEqual([eventA.id]);
    expect(await db.favorites.get(eventA.id)).toMatchObject({ eventId: eventA.id });

    await useFavoritesStore.getState().toggle(eventA.id);
    expect(useFavoritesStore.getState().favorites).toEqual([]);
    expect(await db.favorites.get(eventA.id)).toBeUndefined();
  });

  it("loads persisted favorites newest first", async () => {
    await db.favorites.bulkPut([
      { eventId: eventA.id, favoritedAt: 1000 },
      { eventId: eventB.id, favoritedAt: 2000 },
    ]);
    await useFavoritesStore.getState().load();
    expect(useFavoritesStore.getState().favorites.map((f) => f.eventId)).toEqual([eventB.id, eventA.id]);
  });
});

describe("HomePage 我的收藏", () => {
  it("shows empty hint when no favorites", async () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("我的收藏")).toBeInTheDocument();
    expect(screen.getByText("还没有收藏，在演出页点星标收藏")).toBeInTheDocument();
  });

  it("lists favorited events below recent and star toggle updates instantly", async () => {
    await db.favorites.put({ eventId: eventB.id, favoritedAt: 2000 });
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    // 演出二同时出现在最近演出与我的收藏
    await waitFor(() => expect(screen.getAllByText("演出二")).toHaveLength(2));
    expect(screen.queryByText("还没有收藏，在演出页点星标收藏")).not.toBeInTheDocument();

    // 点最近演出里演出一的星标收藏它，收藏区即时出现
    fireEvent.click(screen.getByRole("button", { name: "收藏演出一" }));
    await waitFor(() => expect(screen.getAllByText("演出一")).toHaveLength(2));
    expect(await db.favorites.get(eventA.id)).toBeDefined();
  });

  it("skips favorites no longer in the catalog", async () => {
    await db.favorites.put({ eventId: "99999999-9999-4999-8999-999999999999", favoritedAt: 3000 });
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("还没有收藏，在演出页点星标收藏")).toBeInTheDocument();
  });
});
