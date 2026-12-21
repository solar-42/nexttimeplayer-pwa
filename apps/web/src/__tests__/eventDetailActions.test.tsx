import type { EventRecord } from "@nexttimeplayer/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveMock } = vi.hoisted(() => ({ resolveMock: vi.fn() }));

vi.mock("../lib/bili", () => ({
  isBilibiliUrl: (url: string) => /bilibili\.com|b23\.tv/.test(url),
  biliApi: { resolve: (url: string) => resolveMock(url) },
}));

import { useCatalogStore } from "../lib/catalogStore";
import { EventDetailPage } from "../routes/EventDetailPage";

const event: EventRecord = {
  schemaVersion: 2,
  kind: "event",
  id: "11111111-1111-4111-8111-111111111111",
  revision: 5,
  updatedAt: "2026-12-01T00:00:00.000Z",
  sources: [],
  data: {
    title: "长春站巡演",
    artistIds: [],
    performanceType: "livehouse",
    originalType: "专场",
    status: "published",
    time: { date: "2026-05-20" },
    location: { mode: "offline", city: "长春", region: "吉林", venue: "音浪Livehouse", address: null },
    setlistStatus: "complete",
    setlist: [],
    links: [{ label: "全程录像", url: "https://www.bilibili.com/video/BV1Md4y1T7VW/", kind: "video" }],
  },
};

const scrollSpy = vi.fn();

beforeEach(() => {
  vi.unstubAllGlobals();
  scrollSpy.mockClear();
  Element.prototype.scrollIntoView = scrollSpy as unknown as typeof Element.prototype.scrollIntoView;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  resolveMock.mockReset();
  resolveMock.mockResolvedValue({
    bvid: "BV1Md4y1T7VW",
    title: "长春站全场",
    desc: "",
    pic: "",
    duration: 300,
    pages: [{ cid: "111", page: 1, part: "秋酿", duration: 300 }],
  });
  useCatalogStore.setState({ ready: true, events: [event] });
});

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={[`/events/${event.id}`]}>
      <Routes>
        <Route path="/events/:id" element={<EventDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("演出详情操作按钮", () => {
  it("把「缓存现场音频」放在「播放现场音频」左侧，次级样式与主按钮区分", async () => {
    renderDetail();
    await screen.findByText("长春站全场");
    const cache = screen.getByRole("button", { name: "缓存现场音频" });
    const play = screen.getByRole("button", { name: "播放现场音频" });
    expect(cache.textContent).toBe("缓存");
    expect(play.textContent).toBe("播放");
    expect(cache.compareDocumentPosition(play) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cache.className).toContain("bg-accent-wash");
    expect(play.className).toContain("bg-accent-fill");
  });

  it("点击后滚动到「曲目与缓存」卡片并聚焦该区域", async () => {
    renderDetail();
    await screen.findByText("长春站全场");
    const section = document.getElementById("event-tracks");
    expect(section).not.toBeNull();
    expect(section).toHaveAttribute("tabindex", "-1");
    await userEvent.click(screen.getByRole("button", { name: "缓存现场音频" }));
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(document.activeElement).toBe(section);
  });
});
