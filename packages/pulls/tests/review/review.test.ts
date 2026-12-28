import { describe, expect, it } from "vitest";
import { readReply, reviewOf, stepOf } from "../../src/review/review.js";

const comment = { path: "a.ts", line: 3, removed: false, text: "Why?" };
const review = { comments: [comment], settles: [{ thread: 4, status: "fixed" }], vote: 10 };

describe("a review from the window", () => {
  it("is taken with only what is known of it: a comment on lines, on part of one, and a reply", () => {
    const part = { ...comment, part: { from: 2, to: 6 }, head: "c1" };
    const reply = { ...comment, thread: 9 };
    const comments = [{ ...comment, end: 5, more: 1 }, part, { ...reply, head: "c1" }];
    expect(reviewOf({ ...review, comments, read: "c1", seen: "c2" })).toEqual({
      ...{ vote: 10, read: "c1", seen: "c2", settles: review.settles },
      comments: [{ ...comment, end: 5 }, part, reply],
    });
    expect(reviewOf(review)).toEqual(review);
  });

  it.each([
    ["no review", null, "comments as a list"],
    ["no thread states", { ...review, settles: undefined }, "thread states as a list"],
    ["a push without its commit", { ...review, read: "" }, "needs its commit"],
    ["a comment that is none", { ...review, comments: [null] }, "file, line, side and text"],
    ["a comment without words", { ...review, comments: [{ ...comment, text: " " }] }, "file, line, side and text"],
    [
      "lines that end before they start",
      { ...review, comments: [{ ...comment, end: 3 }] },
      "file, line, side and text",
    ],
    ["a part of no characters", { ...review, comments: [{ ...comment, part: { from: 2, to: 2 } }] }, "the characters"],
    ["a part that is none", { ...review, comments: [{ ...comment, part: null }] }, "the characters"],
    ["a reply to no thread", { ...review, comments: [{ ...comment, thread: 0 }] }, "its thread and text"],
    [
      "a thread state MoonVane doesn't set",
      { ...review, settles: [{ thread: 4, status: "closed" }] },
      "fixed or wontFix",
    ],
    ["a thread state that is none", { ...review, settles: [null] }, "fixed or wontFix"],
  ])("is refused with %s", (_, wrong, why) => {
    expect(() => reviewOf(wrong)).toThrow(why);
  });
});

it("takes a reply with its thread, its words and whether it resolves", () => {
  const reply = { thread: 4, text: "Done", resolve: true };
  expect(readReply({ ...reply, onWhole: false })).toEqual(reply);
  expect(readReply({ ...reply, onWhole: true })).toEqual({ ...reply, onWhole: true });
  expect(() => readReply(null)).toThrow("needs its thread and text");
  expect(() => readReply({ ...reply, text: " " })).toThrow("needs its thread and text");
  expect(() => readReply({ ...reply, resolve: "yes" })).toThrow("whether it resolves");
});

it("names what a post sends next", () => {
  expect(stepOf(1, 3, 0, 2)).toBe("comment 2 of 3");
  expect(stepOf(3, 3, 1, 2)).toBe("thread state 2 of 2");
  expect(stepOf(3, 3, 2, 2)).toBe("the vote");
});
