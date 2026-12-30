import type { UIMessage } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { closingQuestion, reportedQuestion } from "../../src/conversation/chat-question.js";
import { REPORT_TOOL } from "../../src/protocol.js";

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

describe("reportedQuestion", () => {
  const asks = { question: "Change both?", answers: ["Yes", "No"] };
  const report = (id: string, more: object, state: "complete" | "error" | null = "complete"): UIMessage => {
    const input = { done: "It", left: "", learned: "", ...more };
    const call = { type: "tool-call", id, name: REPORT_TOOL, state: "input-complete" } as const;
    return {
      ...{ id, role: "assistant" },
      parts: [
        // A call that just ran has its input as text alone.
        { ...call, arguments: JSON.stringify(input) },
        ...(state ? [{ type: "tool-result", toolCallId: id, content: "", state } as const] : []),
      ],
    };
  };

  it("is what the newest report that went asks", () => {
    expect(reportedQuestion([report("a", { asks })])).toEqual({ call: "a", asks });
    expect(reportedQuestion([report("a", { asks }), report("b", {}, "error")])).toEqual({ call: "a", asks });
    const old = report("a", { asks: { ...asks, question: "Old?" } });
    expect(reportedQuestion([old, report("b", { asks })])).toEqual({ call: "b", asks });
  });

  it("is null when that report asks nothing, was refused or never got an answer", () => {
    expect(reportedQuestion([])).toBeNull();
    expect(reportedQuestion([report("a", { asks }), report("b", {})])).toBeNull();
    expect(reportedQuestion([report("a", { asks }, "error")])).toBeNull();
    expect(reportedQuestion([report("a", { asks }, null)])).toBeNull();
  });
});
