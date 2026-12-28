import { expect, it } from "vitest";
import type { WorkItemDetails } from "../../src/protocol.js";
import { commentsIn, summaryOf, upToOf } from "../../src/work/item-words.js";

const item = (comments: unknown) => ({ id: 9063, comments }) as unknown as WorkItemDetails;

it("says why a discussion can't be read, or that there is none, before Claude is asked", () => {
  expect(() => commentsIn(item({ error: "answered 429" }))).toThrow("of #9063 couldn't be read: answered 429");
  expect(() => commentsIn(item([]))).toThrow("Nobody has written on #9063 yet");
  expect(commentsIn(item([{ id: 1 }]))).toEqual([{ id: 1 }]);
});

it("takes a summary only with words, for a comment that has a number", () => {
  expect(summaryOf({ summary: " Both are given back. " }, upToOf({ upTo: 4 }))).toEqual({
    upTo: 4,
    text: "Both are given back.",
  });
  expect(() => summaryOf({ summary: " " }, 4)).toThrow("came back empty");
  expect(() => summaryOf(null, 4)).toThrow("came back empty");
  expect(() => upToOf({ upTo: "4" })).toThrow("names the comment it ends with");
  expect(() => upToOf(null)).toThrow("names the comment it ends with");
});
