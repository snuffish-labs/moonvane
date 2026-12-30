import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { placeIn } from "../../../src/renderer/review/answer-places.js";
import type { SentComment } from "../../../src/renderer/review/comments.js";

/** Lines 10 to 12 were "a", "b", "c"; Claude made "b" into "x", with "y" after it. */
const file: FileDiff = {
  ...{ path: "src/a.ts", status: "modified", binary: false, added: 2, removed: 1, blob: "b1" },
  hunks: [
    {
      ...{ oldStart: 10, oldLines: 3, newStart: 12, newLines: 4, section: "" },
      lines: [
        { kind: "context", text: "a", old: 10, new: 12 },
        { kind: "del", text: "b", old: 11 },
        { kind: "add", text: "x", new: 13 },
        { kind: "add", text: "y", new: 14 },
        { kind: "context", text: "c", old: 12, new: 15 },
      ],
    },
  ],
};
const now = ["q", "", "", "", "", "", "", "", "", "", "", "a", "x", "y", "c", "b", "z"];
const on = (line: number, before: string[], more: Partial<SentComment> = {}): SentComment => ({
  ...{ n: 1, path: "src/a.ts", line, removed: false, text: "Why?", before },
  ...(before.length > 1 && { end: line + before.length - 1 }),
  ...more,
});

describe("where a comment you sent shows now", () => {
  it("is the line it was on, where Claude took that out, though the same words stand elsewhere", () => {
    expect(placeIn(on(11, ["b"]), file, now)).toEqual({ path: "src/a.ts", line: 11, removed: true });
    expect(placeIn(on(10, ["a", "b"]), file, now)).toEqual({ path: "src/a.ts", line: 11, removed: true });
  });

  it("is where its lines stand now, when they are all still there", () => {
    expect(placeIn(on(12, ["c"]), file, now)).toEqual({ path: "src/a.ts", line: 15, removed: false });
    expect(placeIn(on(1, ["q"]), file, now)).toEqual({ path: "src/a.ts", line: 1, removed: false });
  });

  it("is the nearest line taken out that read as it did, when its number is another", () => {
    expect(placeIn(on(40, ["b"], { removed: true }), file, now)).toMatchObject({ line: 11, removed: true });
  });

  it("is where the answer says the change is, when nothing is left of it", () => {
    const answer = (line: number) => ({
      answer: {
        state: "fixed" as const,
        text: "Done.",
        changed: [
          { path: "b.ts", line: 1 },
          { path: "src/a.ts", line },
        ],
      },
    });
    expect(placeIn(on(5, ["gone"], answer(14)), file, now)).toEqual({ path: "src/a.ts", line: 14, removed: false });
    expect(placeIn(on(5, ["gone"], answer(99)), file, now)).toBeNull();
    expect(placeIn(on(5, ["gone"]), file, now)).toBeNull();
  });
});
