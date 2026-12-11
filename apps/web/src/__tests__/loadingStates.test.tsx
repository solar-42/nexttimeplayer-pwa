import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { useCatalogStore } from "../lib/catalogStore";
import { EventDetailPage } from "../routes/EventDetailPage";
import { EventsPage } from "../routes/EventsPage";
import { HomePage } from "../routes/HomePage";

function resetCatalog(ready: boolean): void {
  useCatalogStore.setState({ ready, events: [] });
}

beforeEach(() => {
  resetCatalog(false);
});

describe("资料库加载骨架屏", () => {
  it("首页 ready 前显示骨架与加载文案，ready 后消失", () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("正在加载资料库…");
    act(() => resetCatalog(true));
    expect(screen.queryByText("正在加载资料库…")).toBeNull();
  });

  it("时间轴页 ready 前不闪「没有符合条件的演出」", () => {
    render(
      <MemoryRouter>
        <EventsPage />
      </MemoryRouter>,
    );
    expect(screen.queryByText("没有符合条件的演出")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("正在加载资料库…");
  });

  it("详情页 ready 前不闪「未找到该演出」", () => {
    render(
      <MemoryRouter initialEntries={["/events/missing"]}>
        <Routes>
          <Route path="/events/:id" element={<EventDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.queryByText("未找到该演出")).toBeNull();
    expect(screen.getByText("正在加载演出详情…")).toBeInTheDocument();
  });
});
