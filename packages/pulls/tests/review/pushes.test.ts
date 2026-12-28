import { expect, it } from "vitest";
import { rangeOf } from "../../src/review/pushes.js";

it("takes two pushes to compare only in the order they came", () => {
  expect([rangeOf(undefined), rangeOf(null)]).toEqual([null, null]);
  expect(rangeOf({ from: 0, to: 2, more: 1 })).toEqual({ from: 0, to: 2 });
  for (const wrong of ["1..2", { from: 2, to: 2 }, { from: -1, to: 2 }, { from: 1 }])
    expect(() => rangeOf(wrong)).toThrow("the first before the second");
});
