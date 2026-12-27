import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { firstLine, hunkAt, minutesFrom, runsOf, stopsOf } from "../../../src/renderer/review/zen-stops.js";

const file = (path: string, ...starts: number[]): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 0, removed: 0, blob: path },
  hunks: starts.map((at) => ({
    ...{ oldStart: at, oldLines: 2, newStart: at, newLines: 2, section: "" },
    lines: [
      { kind: "context", old: at, new: at, text: "before" },
      { kind: "del", old: at + 1, text: "was" },
      { kind: "add", new: at + 1, text: "is" },
    ],
  })),
});

const chapters = [
  { paths: ["a.ts"], minutes: 5 },
  { paths: ["b.ts", "c.png"], minutes: 9 },
];
const files = [file("a.ts", 3, 20), file("b.ts", 1), file("c.png"), file("package-lock.json", 1), file("d.ts", 7)];

describe("the changes zen mode goes through", () => {
  it("are each file's hunks in the list's order, a file without any as one, and no generated file", () => {
    expect(stopsOf(files, chapters)).toEqual([
      { path: "a.ts", hunk: 0, chapter: 0 },
      { path: "a.ts", hunk: 1, chapter: 0 },
      { path: "b.ts", hunk: 0, chapter: 1 },
      { path: "c.png", hunk: 0, chapter: 1 },
      { path: "d.ts", hunk: 0, chapter: null },
    ]);
    expect(stopsOf(files, null).every((s) => s.chapter === null)).toBe(true);
  });

  it("stand in runs of a chapter, whose minutes count until its last change is passed", () => {
    const stops = stopsOf(files, chapters);
    const runs = (by: "chapter" | "path") => runsOf(stops, by).map((r) => [r.first[by], r.from, r.count]);
    expect(runs("chapter")).toEqual([
      [0, 0, 2],
      [1, 2, 2],
      [null, 4, 1],
    ]);
    // A review without chapters has one for each file.
    expect(runs("path").slice(0, 2)).toEqual([
      ["a.ts", 0, 2],
      ["b.ts", 2, 1],
    ]);
    expect([0, 1, 2, 3, 4].map((at) => minutesFrom(stops, at, chapters))).toEqual([14, 14, 9, 9, 0]);
  });

  it("are found by a line of either side, and not by one the diff leaves out", () => {
    const [a] = files as [FileDiff];
    expect([hunkAt(a, null), hunkAt(a, 21), hunkAt(a, 21, true), hunkAt(a, 12)]).toEqual([0, 1, 1, -1]);
    // An unchanged line's old number, where a thread on the old side can be.
    expect(hunkAt(a, 20, true)).toBe(1);
  });

  it("start at the first line they add, or the first they take away", () => {
    const moved: FileDiff["hunks"][number] = {
      ...{ oldStart: 200, oldLines: 1, newStart: 300, newLines: 1, section: "" },
      lines: [
        { kind: "del", old: 200, text: "was" },
        { kind: "add", new: 300, text: "is" },
      ],
    };
    expect(firstLine(moved)).toEqual({ line: 300, removed: false });
    expect(firstLine({ ...moved, lines: moved.lines.slice(0, 1) })).toEqual({ line: 200, removed: true });
    expect(firstLine(undefined)).toEqual({ line: null, removed: false });
  });
});
