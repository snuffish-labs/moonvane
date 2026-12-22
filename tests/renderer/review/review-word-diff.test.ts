import type { DiffLine } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { changedWords, marked, marksOf } from "../../../src/renderer/review/word-diff.js";

const text = (s: string, rs: { from: number; to: number }[]) => rs.map((r) => s.slice(r.from, r.to));

describe("changed words", () => {
  it("marks only the words that changed", () => {
    const before = "        return !_sentAt.ContainsKey(userId);";
    const after = "        return !_sentAt.TryGetValue(userId, out var at)";
    const w = changedWords(before, after);
    expect(w && text(before, w.before)).toEqual(["ContainsKey", ";"]);
    expect(w && text(after, w.after)).toEqual(["TryGetValue", ", out var at"]);
  });

  it("marks nothing in lines that have too little in common", () => {
    expect(changedWords("const a = 1;", "throw new Error(message);")).toBeNull();
  });

  it("pairs removed and added lines in order, as far as the shorter run goes", () => {
    const del = (text: string, old: number): DiffLine => ({ kind: "del", text, old });
    const add = (text: string, n: number): DiffLine => ({ kind: "add", text, new: n });
    const paired = [del("let a = 1;", 1), add("let a = 2;", 1)];
    expect([...marksOf(paired).values()]).toEqual([[{ from: 8, to: 9 }], [{ from: 8, to: 9 }]]);
    const extra = add("let b = 3;", 2);
    const longer = marksOf([del("let a = 1;", 1), add("let a = 2;", 1), extra]);
    expect(longer.size).toBe(2);
    expect(longer.has(extra)).toBe(false);
  });

  it("cuts a line's coloured tokens at its marks", () => {
    const tokens = [{ text: "return ", role: "keyword" as const }, { text: "a.Foo(x)" }];
    expect(marked(tokens, [{ from: 9, to: 12 }])).toEqual([
      { text: "return ", role: "keyword", marked: false },
      { text: "a.", marked: false },
      { text: "Foo", marked: true },
      { text: "(x)", marked: false },
    ]);
  });
});
