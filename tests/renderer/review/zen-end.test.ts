import type { FileDiff } from "@moonvane/core";
import { expect, it } from "vitest";
import { endRows } from "../../../src/renderer/review/zen-end.js";
import { stopsOf } from "../../../src/renderer/review/zen-stops.js";

const file = (path: string, hunks: FileDiff["hunks"]): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 0, removed: 0, blob: path, hunks },
});
const adds = (from: number, count: number): FileDiff["hunks"][number] => ({
  ...{ oldStart: from, oldLines: 0, newStart: from, newLines: count, section: "" },
  lines: Array.from({ length: count }, (_, i) => ({ kind: "add", new: from + i, text: "x" })),
});
const removes: FileDiff["hunks"][number] = {
  ...{ oldStart: 7, oldLines: 1, newStart: 6, newLines: 0, section: "" },
  lines: [{ kind: "del", old: 7, text: "x" }],
};
const files = [file("a.ts", [adds(1, 5), adds(20, 1), removes]), file("b.ts", [adds(1, 3)]), file("c.png", [])];
const on = (path: string, line: number, removed = false) => ({ path, line, removed });
const none = { drafts: [], waiting: [], discarded: [], isRead: () => true };
const says = (has: Partial<Parameters<typeof endRows>[2]>) =>
  endRows(stopsOf(files, null), files, { ...none, ...has }).map((r) => [r.says, r.waits]);

it("names the lines of each change, those of a removal as they were, and none for a file without lines", () => {
  const rows = endRows(stopsOf(files, null), files, none);
  expect(rows.map((r) => r.lines)).toEqual(["lines 1–5", "line 20", "removed line 7", "lines 1–3", null]);
});

it("says what you did in each change, and what still waits there", () => {
  const drafts = [on("a.ts", 2), on("a.ts", 3), on("a.ts", 7, true), { ...on("b.ts", 1), thread: 4 }];
  const done = says({ drafts, waiting: [on("a.ts", 4)], discarded: [on("a.ts", 20)] });
  expect(done).toEqual([
    ["2 comments drafted, suggestion on line 4 waits", true],
    ["Suggestion discarded", false],
    ["1 comment drafted", false],
    ["1 reply drafted", false],
    ["Read", false],
  ]);
  expect(says({ waiting: [on("b.ts", 1), on("b.ts", 2)] })[3]).toEqual(["2 suggestions wait", true]);
});

it("doesn't call a change read that never showed", () => {
  expect(says({ isRead: (s) => s.path !== "b.ts" })[3]).toEqual(["Not read yet", true]);
  const waiting = [on("b.ts", 2)];
  expect(says({ waiting, isRead: () => false })[3]).toEqual(["Not read yet, suggestion on line 2 waits", true]);
});
