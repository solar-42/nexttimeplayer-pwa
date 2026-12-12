import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Badge } from "../components/ui/Badge";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
import { ListRow } from "../components/ui/ListRow";
import { SearchField } from "../components/ui/SearchField";
import { SelectField } from "../components/ui/SelectField";
import { Switch } from "../components/ui/Switch";

describe("Button", () => {
  it("maps the four variants to accent-fill / tint / plain / danger", () => {
    render(
      <>
        <Button variant="filled">安装</Button>
        <Button variant="tinted">清理</Button>
        <Button variant="plain">稍后</Button>
        <Button variant="destructive">清除</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "安装" }).className).toContain("bg-accent-fill");
    expect(screen.getByRole("button", { name: "安装" }).className).toContain("text-on-accent");
    expect(screen.getByRole("button", { name: "清理" }).className).toContain("text-accent-text");
    expect(screen.getByRole("button", { name: "稍后" }).className).toContain("text-accent-text");
    expect(screen.getByRole("button", { name: "清除" }).className).toContain("bg-danger");
    expect(screen.getByRole("button", { name: "安装" }).className).not.toContain(["bg-accent", "text-white"].join(" "));
  });

  it("keeps the 44px default and the 36px compact size", () => {
    render(
      <>
        <Button>默认</Button>
        <Button size="compact">紧凑</Button>
      </>,
    );
    expect(screen.getByRole("button", { name: "默认" }).className).toContain("min-h-11");
    expect(screen.getByRole("button", { name: "紧凑" }).className).toContain("min-h-9");
  });
});

describe("Switch", () => {
  it("exposes role=switch and toggles on click", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<Switch checked={false} onChange={onChange} aria-label="仅在 Wi-Fi 下自动缓存" />);
    const control = screen.getByRole("switch", { name: "仅在 Wi-Fi 下自动缓存" });
    expect(control).toHaveAttribute("aria-checked", "false");
    expect(control.className).toContain("h-11");
    await userEvent.click(control);
    expect(onChange).toHaveBeenLastCalledWith(true);
    rerender(<Switch checked onChange={onChange} aria-label="仅在 Wi-Fi 下自动缓存" />);
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});

describe("InsetGroup / ListRow", () => {
  it("renders an optional footnote header and hairline separators between rows", () => {
    render(
      <InsetGroup title="最近演出">
        <ListRow title="第一行" subtitle="副标题" />
        <ListRow title="第二行" />
      </InsetGroup>,
    );
    expect(screen.getByRole("heading", { name: "最近演出" }).className).toContain("text-footnote");
    expect(screen.getByText("第一行").className).toContain("truncate");
    expect(screen.getByText("副标题").className).toContain("text-footnote");
    const group = screen.getByRole("heading", { name: "最近演出" }).closest("section")?.querySelector(".overflow-hidden");
    expect(group?.className).toContain("[&>*+*]:hairline-t");
    expect(group?.className).toContain("rounded-card");
  });
});

describe("Badge", () => {
  it("renders a caption pill with a tone marker and visible text", () => {
    render(
      <>
        <Badge tone="info">进行中</Badge>
        <Badge>已发布</Badge>
      </>,
    );
    const info = screen.getByText("进行中").closest("[data-tone]");
    expect(info).toHaveAttribute("data-tone", "info");
    expect(screen.getByText("已发布").closest("[data-tone]")).toHaveAttribute("data-tone", "neutral");
  });
});

describe("Banner", () => {
  it("passes the role through and renders actions", () => {
    render(
      <Banner role="status" icon={<span data-testid="banner-icon" />} actions={<Button variant="filled">安装</Button>}>
        安装到桌面，离线也能听现场录音
      </Banner>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("安装到桌面");
    expect(screen.getByRole("button", { name: "安装" })).toBeInTheDocument();
    expect(screen.getByTestId("banner-icon")).toBeInTheDocument();
  });
});

describe("SearchField", () => {
  function Harness() {
    const [value, setValue] = useState("");
    return <SearchField value={value} onChange={setValue} />;
  }

  it("keeps the 搜索演出 accessible name and clears on demand", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByLabelText("搜索演出");
    await user.type(input, "秋酿");
    expect(input).toHaveValue("秋酿");
    await user.click(screen.getByRole("button", { name: "清除搜索" }));
    expect(input).toHaveValue("");
  });
});

describe("SelectField", () => {
  it("keeps the native select with its accessible label", async () => {
    const onChange = vi.fn();
    render(
      <SelectField label="按城市筛选" value="" onChange={onChange}>
        <option value="">全部城市</option>
        <option value="长春">长春</option>
      </SelectField>,
    );
    await userEvent.selectOptions(screen.getByLabelText("按城市筛选"), "长春");
    expect(onChange).toHaveBeenCalledWith("长春");
  });
});
