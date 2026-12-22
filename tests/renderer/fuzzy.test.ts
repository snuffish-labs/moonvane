import { describe, expect, it } from "vitest";
import { fuzzyMatches, fuzzyScore } from "../../src/renderer/fuzzy.js";

describe("fuzzy search", () => {
  it("matches letters in order across words, each next to the last or at a word's start", () => {
    for (const query of ["startsess", "stse", "start a session", "SESS", "sas", "sess start"]) {
      expect(fuzzyMatches(query, "Start a session"), query).toBe(true);
    }
    expect(fuzzyMatches("srt", "showReviewTab")).toBe(true);
    expect(fuzzyMatches("srcat", "src/a.test.ts")).toBe(true);
  });

  it("doesn't match letters out of order, missing, or picked from the middle of words", () => {
    for (const query of ["sesstart", "zebra", "sttn", "nses"]) {
      expect(fuzzyMatches(query, "Start a session"), query).toBe(false);
    }
    expect(fuzzyMatches("dot", "Show keyboard shortcuts")).toBe(false);
  });

  it("matches everything with an empty query", () => {
    expect(fuzzyScore("  ", ["anything"])).toBe(0);
  });

  it("ranks a word's start above scattered letters, and the text's start above a later word", () => {
    const score = (query: string, text: string) => fuzzyScore(query, [text]) ?? -1;
    expect(score("show", "Show History")).toBeGreaterThan(score("show", "Session History Old Words"));
    expect(score("hist", "History")).toBeGreaterThan(score("hist", "Show History"));
    expect(score("set", "Settings")).toBeGreaterThan(score("set", "Start empty tabs"));
  });

  it("counts a match in an earlier field for more, and needs every word to match a field", () => {
    expect(fuzzyScore("dot", ["dotfiles", ""]) ?? -1).toBeGreaterThan(fuzzyScore("dot", ["Approve", "dotfiles"]) ?? -1);
    expect(fuzzyScore("approve dot", ["Approve Bash?", "dotfiles"])).not.toBeNull();
    expect(fuzzyScore("approve zebra", ["Approve Bash?", "dotfiles"])).toBeNull();
  });
});
