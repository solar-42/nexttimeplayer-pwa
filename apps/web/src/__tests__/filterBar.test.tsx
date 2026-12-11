import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { FilterBar, type Filters } from "../components/FilterBar";

function Harness() {
  const [filters, setFilters] = useState<Filters>({ year: "", city: "", performanceType: "", hasBilibili: false });
  return (
    <FilterBar
      years={["2023", "2022"]}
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

  it("offers an all-years default and the provided year options", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const yearSelect = screen.getByLabelText("按年份筛选");
    expect(yearSelect).toHaveValue("");
    expect(within(yearSelect).getByRole("option", { name: "全部年份" })).toBeInTheDocument();
    expect(within(yearSelect).getByRole("option", { name: "2023" })).toBeInTheDocument();
    expect(within(yearSelect).getByRole("option", { name: "2022" })).toBeInTheDocument();
    await user.selectOptions(yearSelect, "2023");
    expect(screen.getByLabelText("按年份筛选")).toHaveValue("2023");
  });
});
