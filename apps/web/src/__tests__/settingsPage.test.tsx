import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, DEFAULT_SETTINGS } from "../lib/db";
import { SettingsPage } from "../routes/SettingsPage";

beforeEach(async () => {
  await db.settings.clear();
});

describe("SettingsPage 歌词与隐私", () => {
  it("rejects cookies without SESSDATA and saves valid ones with a masked tail", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);
    const input = screen.getByLabelText("B站 Cookie");
    await user.type(input, "foo=bar");
    await user.click(screen.getByRole("button", { name: "保存 Cookie" }));
    expect(await screen.findByText("Cookie 需包含 SESSDATA")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "SESSDATA=abcdef1234");
    await user.click(screen.getByRole("button", { name: "保存 Cookie" }));
    expect(await screen.findByText(/已保存（尾号 1234）/)).toBeInTheDocument();
    const row = await db.settings.get(1);
    expect(row?.biliCookie).toBe("SESSDATA=abcdef1234");
  });

  it("clears the saved cookie", async () => {
    await db.settings.put({ ...DEFAULT_SETTINGS, biliCookie: "SESSDATA=zzzz9999" });
    const user = userEvent.setup();
    render(<SettingsPage />);
    expect(await screen.findByText(/已保存（尾号 9999）/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "清除" }));
    expect(await screen.findByText("未配置 Cookie")).toBeInTheDocument();
    expect((await db.settings.get(1))?.biliCookie).toBeNull();
  });

  it("persists the wake lock toggle", async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);
    await user.click(screen.getByRole("checkbox", { name: /歌词页保持屏幕常亮/ }));
    await vi.waitFor(async () => expect((await db.settings.get(1))?.wakeLock).toBe(true));
  });

  it("keeps the cookie input and wake lock row at the 44px touch target", () => {
    render(<SettingsPage />);
    expect(screen.getByLabelText("B站 Cookie").className).toContain("min-h-11");
    const checkbox = screen.getByRole("checkbox", { name: /歌词页保持屏幕常亮/ });
    expect(checkbox.closest("label")?.className).toContain("min-h-11");
  });
});
