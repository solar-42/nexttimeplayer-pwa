import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { FilterBar, type Filters } from "../components/FilterBar";

function Harness() {
  const [filters, setFilters] = useState<Filters>({ city: "", performanceType: "", hasBilibili: false });
  return (
    <FilterBar
      cities={["长春", "上海"]}
      types={["专场", "音乐节"]}
      filters={filters}
      onChange={setFilters}
    />
  );
}

describe("FilterBar", () => {
  it("keeps the native selects and moves the B站 filter to a switch", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.selectOptions(screen.getByLabelText("按城市筛选"), "长春");
    expect(screen.getByLabelText("按城市筛选")).toHaveValue("长春");
    await user.selectOptions(screen.getByLabelText("按类型筛选"), "音乐节");
    expect(screen.getByLabelText("按类型筛选")).toHaveValue("音乐节");
    const toggle = screen.getByRole("switch", { name: "仅有 B站 视频" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await user.click(toggle);
    expect(screen.getByRole("switch", { name: "仅有 B站 视频" })).toHaveAttribute("aria-checked", "true");
  });
});
