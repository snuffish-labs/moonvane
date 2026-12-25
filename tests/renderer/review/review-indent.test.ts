import { describe, expect, it } from "vitest";
import { guidesOf } from "../../../src/renderer/review/indent.js";

const guides = (...lines: string[]) =>
  guidesOf(
    lines.map((text) => ({ text })),
    8,
  );

describe("indent guides", () => {
  it("run up to a line's own indentation, a tab to the next of eight columns", () => {
    expect(guides("a {", "    b", "\tc", "  \td", "}")).toEqual([0, 4, 8, 8, 0]);
  });

  it("run through an empty line at the lesser indentation of the lines around it", () => {
    expect(guides("    a", "", "   ", "        b", "", "}")).toEqual([4, 4, 4, 8, 0, 0]);
    expect(guides("", "    a", "")).toEqual([0, 4, 0]);
  });
});
