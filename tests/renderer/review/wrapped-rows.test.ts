import { describe, expect, it } from "vitest";
import { hangIn, longestOf, wrappedRows } from "../../../src/renderer/review/wrapped-rows.js";

/** Rows of `text` where 20 characters fit and the wrapped ones sit in as in a review. */
const rows = (text: string, tab = 4) => wrappedRows(text, tab, { first: 20, hang: hangIn(8, tab) });

describe("wrappedRows", () => {
  it("counts one row for a line that fits, and for an empty one", () => {
    expect(rows("")).toBe(1);
    expect(rows("x".repeat(20))).toBe(1);
  });

  it("moves a whole word on, and lets the spaces before it hang", () => {
    expect(rows(`${"a".repeat(20)} b`)).toBe(2);
    expect(rows(`${"a".repeat(20)}     `)).toBe(1);
    // 16 fit on the second row, four in from the line's start.
    expect(rows(`${"a".repeat(15)} ${"b".repeat(16)}`)).toBe(2);
    expect(rows(`${"a".repeat(15)} ${"b".repeat(16)} c`)).toBe(3);
  });

  it("breaks a word wider than a row anywhere, and one with a hyphen after it", () => {
    expect(rows("x".repeat(36))).toBe(2);
    expect(rows("x".repeat(37))).toBe(3);
    expect(rows(`${"a".repeat(18)}-${"b".repeat(16)}`)).toBe(2);
  });

  it("sits the wrapped rows in by the line's own indentation, tabs too, up to the most", () => {
    // 4 + 4 in: 12 fit on each row after the first.
    expect(rows(`    ${"a".repeat(16)} ${"b".repeat(12)}`)).toBe(2);
    expect(rows(`\t${"a".repeat(16)} ${"b".repeat(12)}`)).toBe(2);
    expect(rows(`\t${"a".repeat(16)} ${"b".repeat(13)}`)).toBe(3);
    expect(rows(`\t\t${"a".repeat(12)} ${"b".repeat(12)}`)).toBe(2);
  });

  it("breaks between the characters of Chinese, which are wider than the code's own", () => {
    // 12 of them are as wide as 20 characters of code.
    expect(rows("界".repeat(12))).toBe(1);
    expect(rows("界".repeat(13))).toBe(2);
    expect(rows(`${"a".repeat(15)}${"界".repeat(4)}`)).toBe(2);
  });
});

it("says how wide the longest line is, tabs and wide characters too", () => {
  expect(longestOf([], 4)).toBe(0);
  expect(longestOf(["abc", "\tabc", "a\tb"], 4)).toBe(7);
  expect(longestOf(["界".repeat(6), "abc"], 4)).toBeCloseTo(10, 1);
});
