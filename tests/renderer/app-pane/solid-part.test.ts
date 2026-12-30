import { expect, it } from "vitest";
import { solidPart } from "../../../src/renderer/app-pane/solid-part.js";

/** A picture by how solid each point is: `#` wholly, `t` a little see-through, `:` a shadow, a space not at all. */
const picture = (...rows: string[]) =>
  [...rows.join("")].flatMap((c) => [0, 0, 0, c === "#" ? 255 : c === "t" ? 217 : c === ":" ? 90 : 0]);

it("is the window without its shadow, also where its corners are round", () => {
  const rgba = picture("        ", " :####: ", " :####: ", "  ::::  ");
  expect(solidPart(rgba, 8, 4)).toEqual({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
  const round = picture("  ##  ", " #### ", "  ##  ", "      ");
  expect(solidPart(round, 6, 4)).toEqual({ x: 1 / 6, y: 0, width: 4 / 6, height: 0.75 });
});

it("keeps a window's see-through parts, such as a terminal's", () => {
  expect(solidPart(picture(":##:", ":tt:", ":tt:", "::::"), 4, 4)).toEqual({ x: 0.25, y: 0, width: 0.5, height: 0.75 });
});

it("is all of a picture that is see-through everywhere", () => {
  expect(solidPart(picture("::", "::"), 2, 2)).toEqual({ x: 0, y: 0, width: 1, height: 1 });
});
