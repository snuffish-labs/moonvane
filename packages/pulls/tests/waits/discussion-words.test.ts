import { expect, it } from "vitest";
import { commentsIn, draftRequest, summaryOf, summaryRequest, upToOf } from "../../src/waits/discussion-words.js";

const item = (comments: unknown) => ({ id: 9063, comments }) as unknown as Parameters<typeof commentsIn>[0];

it("says why a discussion can't be read, or that there is none, before Claude is asked", () => {
  expect(() => commentsIn(item({ error: "answered 429" }))).toThrow("of #9063 couldn't be read: answered 429");
  expect(() => commentsIn(item([]))).toThrow("Nobody has written on #9063 yet");
  expect(commentsIn(item([{ id: 1 }]))).toEqual([{ id: 1 }]);
});

const said = (id: number, text: string) => ({
  ...{ id, created: "2026-12-01T08:00:00Z", mentions: false },
  ...{ author: { id: "t", name: "Tove N.", you: false }, text: { format: "markdown", text } },
});

it("gives Claude the newest of a discussion that is too long, and says how many it leaves out", () => {
  const comments = Array.from({ length: 300 }, (_, i) => said(i + 1, `Part ${i + 1}. ${"x".repeat(990)}`));
  const long = { ...item(comments), title: "Paste", description: { format: "markdown", text: "y".repeat(900_000) } };
  const both = [
    draftRequest("/code", long as never, null, { anyway: false, markdown: false }).prompt,
    summaryRequest("/code", long as never, 300).prompt,
  ];
  for (const prompt of both) {
    expect(prompt.length).toBeLessThan(140_000);
    expect(prompt).toMatch(/"leftOut": "20\d earlier messages"/);
    expect(prompt).toContain("Part 300.");
    expect(prompt).not.toContain("Part 1.");
  }
  expect(both[0]).toContain("(the rest is cut)");
});

it("asks for code in backticks only where the place reads Markdown", () => {
  const prompt = (markdown: boolean) =>
    draftRequest("/code", { ...item([said(1, "Which one?")]), title: "Paste" }, null, { anyway: false, markdown })
      .prompt;
  expect(prompt(true)).toContain("in backticks");
  expect(prompt(false)).toContain("no Markdown");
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
