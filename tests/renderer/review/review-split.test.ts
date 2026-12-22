import type { DiffLine } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { splitRows } from "../../../src/renderer/review/split.js";

const ctx = (n: number): DiffLine => ({ kind: "context", text: `c${n}`, old: n, new: n });
const del = (n: number): DiffLine => ({ kind: "del", text: `d${n}`, old: n });
const add = (n: number): DiffLine => ({ kind: "add", text: `a${n}`, new: n });
const texts = (rows: ReturnType<typeof splitRows>) => rows.map((r) => [r.left?.text ?? null, r.right?.text ?? null]);

describe("splitRows", () => {
  it("pairs removed lines with the added lines after them, and keeps context on both sides", () => {
    expect(texts(splitRows([ctx(1), del(2), del(3), add(2), ctx(4)]))).toEqual([
      ["c1", "c1"],
      ["d2", "a2"],
      ["d3", null],
      ["c4", "c4"],
    ]);
  });

  it("gives an addition alone an empty old side, and starts again at a removal after additions", () => {
    expect(texts(splitRows([add(1), add(2), del(3), add(3)]))).toEqual([
      [null, "a1"],
      [null, "a2"],
      ["d3", "a3"],
    ]);
  });
});
