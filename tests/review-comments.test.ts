import { describe, expect, it } from "vitest";
import { reviewMessage } from "../src/renderer/review/comments.js";

describe("reviewMessage", () => {
  it("asks for changes with each comment under its file and line", () => {
    expect(
      reviewMessage("changes", "This turn", [
        { path: "src/a.ts", line: 12, removed: false, text: "Name this for what it holds. " },
        { path: "src/b.ts", line: 3, removed: true, text: "Keep this check." },
      ]),
    ).toBe(
      "I reviewed your changes (This turn). Please make these changes:\n\n" +
        "- `src/a.ts:12`: Name this for what it holds.\n" +
        "- `src/b.ts:3` (removed line): Keep this check.",
    );
  });

  it("names a range by its first and last line", () => {
    expect(
      reviewMessage("changes", "This turn", [
        { path: "src/a.ts", line: 21, end: 23, removed: false, text: "Pull this out." },
        { path: "src/b.ts", line: 3, end: 4, removed: true, text: "Keep these." },
      ]),
    ).toBe(
      "I reviewed your changes (This turn). Please make these changes:\n\n" +
        "- `src/a.ts:21–23`: Pull this out.\n" +
        "- `src/b.ts:3–4` (removed lines): Keep these.",
    );
  });

  it("approves alone, or with notes", () => {
    expect(reviewMessage("approve", "Whole session", [])).toBe(
      "I reviewed your changes (Whole session) and approve them.",
    );
    expect(reviewMessage("approve", "Whole session", [{ path: "a.md", line: 1, removed: false, text: "Nice." }])).toBe(
      "I reviewed your changes (Whole session) and approve them.\n\nA few notes:\n\n- `a.md:1`: Nice.",
    );
  });
});
