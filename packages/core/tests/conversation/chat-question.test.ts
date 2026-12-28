import { describe, expect, it } from "vitest";
import { closingQuestion } from "../../src/conversation/chat-question.js";

describe("closingQuestion", () => {
  it("is the last sentence of a reply whose last paragraph ends in a question mark, without its Markdown", () => {
    for (const [reply, question] of [
      ["Which work item may I use as a test?", "Which work item may I use as a test?"],
      ["Both fixed.\n\nThe limit is 3 now. Should it be a setting?\n", "Should it be a setting?"],
      ["It wraps\nover two lines.\nIs that\nfine?", "Is that fine?"],
      [
        "**Should I merge `main` into [the branch](https://example.com/a?b) first?**",
        "Should I merge main into the branch first?",
      ],
      ["Two things:\n\n1. Is *this* right?\n2. Do I rename retry_count?", "Do I rename retry_count?"],
      ["Use `__init__` or `**kwargs` in [`a_b`](a.py)?", "Use __init__ or **kwargs in a_b?"],
      ["```ts\nconst a = 1;\n```\nKeep it?", "Keep it?"],
    ])
      expect(closingQuestion(reply as string)).toBe(question);
  });

  it("is null for a statement, and for a question in the middle, in code or in a quote", () => {
    for (const reply of [
      "",
      "All tests pass.",
      "Should it be a setting? I made it one.",
      "Should it be a setting?\n\nI went on with a constant.",
      "It reads:\n\n```\nAre you sure?\n```",
      "It reads:\n\n~~~\nAre you sure?",
      "The button calls `sure?`",
      "The page asks:\n\n> Are you sure?",
      "The page asks:\n> Are you\n> sure?",
    ])
      expect(closingQuestion(reply)).toBeNull();
  });
});
