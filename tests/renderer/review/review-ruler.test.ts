import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { lengthOf, rulerMarks } from "../../../src/renderer/review/ruler-marks.js";

const hunk = (oldStart: number, newStart: number, lines: Line[]) => ({
  oldStart,
  oldLines: lines.filter((l) => l.kind !== "add").length,
  newStart,
  newLines: lines.filter((l) => l.kind !== "del").length,
  section: "",
  lines,
});
const file = (hunks: FileDiff["hunks"], over: Partial<FileDiff> = {}): FileDiff => ({
  path: "src/a.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b1",
  hunks,
  ...over,
});
/** Two lines go in at 11, one is swapped at 102 (100 before), and two go at the old 200 and 201. */
const changed = file([
  hunk(10, 10, [
    { kind: "context", text: "a", old: 10, new: 10 },
    { kind: "add", text: "b", new: 11 },
    { kind: "add", text: "c", new: 12 },
  ]),
  hunk(100, 102, [
    { kind: "del", text: "d", old: 100 },
    { kind: "add", text: "e", new: 102 },
  ]),
  hunk(199, 201, [
    { kind: "context", text: "f", old: 199, new: 201 },
    { kind: "del", text: "g", old: 200 },
    { kind: "del", text: "h", old: 201 },
  ]),
]);

describe("the overview ruler's marks", () => {
  it("places each hunk by its line numbers, whether or not its lines are drawn", () => {
    expect(rulerMarks(changed, [])).toEqual([
      { kind: "add", from: 11, to: 12, name: "change 1 · lines 11–12" },
      { kind: "both", from: 102, to: 102, name: "change 2 · line 102" },
      // Removed lines sit where they were, after line 201 now.
      { kind: "del", from: 202, to: 202, name: "change 3 · line 202" },
    ]);
  });

  it("names a thread, a suggestion and a draft of this file, and places those on removed lines where they were", () => {
    const at = { path: "src/a.ts", removed: false };
    const marks = rulerMarks(changed, [
      { ...at, kind: "thread", line: 76 },
      { ...at, kind: "suggestion", line: 11 },
      { ...at, kind: "draft", line: 11, end: 12 },
      { ...at, kind: "thread", line: 201, removed: true },
      // An unchanged line's old number, in the gap after the first hunk, where the file has grown by two.
      { ...at, kind: "thread", line: 50, removed: true },
      { ...at, path: "src/b.ts", kind: "thread", line: 1 },
    ]);
    expect(marks.slice(3)).toEqual([
      { kind: "thread", from: 76, to: 76, name: "thread · line 76" },
      { kind: "suggestion", from: 11, to: 11, name: "Claude's suggestion · line 11" },
      { kind: "draft", from: 11, to: 12, name: "your draft · lines 11–12" },
      { kind: "thread", from: 202, to: 202, name: "thread · line 201, removed" },
      { kind: "thread", from: 52, to: 52, name: "thread · line 50, removed" },
    ]);
  });

  it("counts a deleted file by its old lines", () => {
    const gone = file(
      [
        hunk(1, 0, [
          { kind: "del", text: "a", old: 1 },
          { kind: "del", text: "b", old: 2 },
        ]),
      ],
      { status: "deleted", blob: null },
    );
    expect(rulerMarks(gone, [{ kind: "draft", path: "src/a.ts", line: 2, removed: true }])).toEqual([
      { kind: "del", from: 1, to: 2, name: "change 1 · lines 1–2" },
      { kind: "draft", from: 2, to: 2, name: "your draft · line 2, removed" },
    ]);
    expect(lengthOf(gone, null, [])).toBe(2);
  });

  it("is as long as the file once it is read, and until then as its hunks and marks reach", () => {
    expect(lengthOf(changed, null, [])).toBe(201);
    expect(lengthOf(changed, 500, [])).toBe(500);
    expect(lengthOf(file([]), null, [])).toBe(1);
    // A thread past the last hunk keeps its place before the file is read.
    const thread = rulerMarks(changed, [{ kind: "thread", path: "src/a.ts", line: 320, removed: false }]);
    expect(lengthOf(changed, null, thread)).toBe(320);
    // Once it is read, one a push left past the end doesn't stretch it.
    expect(lengthOf(changed, 250, thread)).toBe(250);
  });
});
