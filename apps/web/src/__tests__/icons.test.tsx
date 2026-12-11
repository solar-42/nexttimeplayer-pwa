import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  ArrowUpRight,
  BackwardEnd,
  CatMark,
  ChevronLeft,
  ChevronRight,
  ForwardEnd,
  Gearshape,
  HandRaised,
  House,
  Magnifyingglass,
  MusicNoteList,
  Pause,
  Play,
  SpeakerWave,
  Sync,
  Trash,
  WifiSlash,
  XmarkCircle,
} from "../components/icons";

const ICONS = [
  House,
  MusicNoteList,
  HandRaised,
  Gearshape,
  Magnifyingglass,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  BackwardEnd,
  ForwardEnd,
  SpeakerWave,
  ArrowUpRight,
  XmarkCircle,
  WifiSlash,
  Sync,
  Trash,
];

describe("icons", () => {
  it("renders 17 decorative 24-grid icons", () => {
    const { container } = render(
      <div>
        {ICONS.map((Icon, index) => (
          <Icon key={index} />
        ))}
      </div>,
    );
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(17);
    for (const svg of svgs) {
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(svg).toHaveAttribute("focusable", "false");
      expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
    }
  });

  it("renders the brand cat mark with currentColor fill", () => {
    const { container } = render(<CatMark size={16} />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("viewBox", "0 0 1024 1024");
    expect(svg).toHaveAttribute("fill", "currentColor");
    expect(svg).toHaveAttribute("width", "16");
    expect(svg).toHaveAttribute("aria-hidden", "true");
  });
});
