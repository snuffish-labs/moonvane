import type { FileDiff, Hunk } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { gapLines, gapsOf } from "../../../src/renderer/review/gaps.js";

const hunk = (oldStart: number, oldLines: number, newStart: number, newLines: number): Hunk => ({
  oldStart,
  oldLines,
  newStart,
  newLines,
  section: "",
  lines: [],
});
const file = (hunks: Hunk[], more: Partial<FileDiff> = {}): FileDiff => ({
  path: "a.ts",
  status: "modified",
  binary: false,
  added: 0,
  removed: 0,
  blob: "b",
  hunks,
  ...more,
});

describe("gapsOf", () => {
  it("finds the unchanged lines before, between and after hunks, numbered on both sides", () => {
    // Lines 5–11 old became 5–12 new (one added); 40–46 old became 41–46 new (one removed).
    const gaps = gapsOf(file([hunk(5, 7, 5, 8), hunk(40, 7, 41, 6)]));
    expect(gaps).toEqual([
      { before: 0, from: 1, to: 4, offset: 0 },
      { before: 1, from: 13, to: 40, offset: -1 },
      { before: 2, from: 47, to: null, offset: 0 },
    ]);
    const lines = Array.from({ length: 48 }, (_, i) => `line ${i + 1}`);
    const [, between, end] = gaps;
    if (!(between && end)) throw new Error("expected three gaps");
    expect(gapLines(between, lines).at(0)).toEqual({ kind: "context", text: "line 13", old: 12, new: 13 });
    expect(gapLines(end, lines).map((l) => [l.old, l.new])).toEqual([
      [47, 47],
      [48, 48],
    ]);
  });

  it("reads a hunk that only adds as starting after the line it names", () => {
    expect(gapsOf(file([hunk(3, 0, 4, 2)]))).toEqual([
      { before: 0, from: 1, to: 3, offset: 0 },
      { before: 1, from: 6, to: null, offset: -2 },
    ]);
  });

  it("has none for a new, deleted or binary file", () => {
    expect(gapsOf(file([hunk(0, 0, 1, 3)], { status: "added" }))).toEqual([]);
    expect(gapsOf(file([hunk(1, 3, 0, 0)], { status: "deleted" }))).toEqual([]);
    expect(gapsOf(file([], { binary: true }))).toEqual([]);
  });
});
