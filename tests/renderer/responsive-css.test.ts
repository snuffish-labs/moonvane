import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("responsive CSS breakpoints", () => {
  it("keeps the strip over a coordinator on one line where the plan strip wraps", () => {
    const css = read("../../src/renderer/coordinator/works-in.css");
    // Two classes, so it wins over the narrow window's rule for .kd-plan-strip wherever the sheets load.
    expect(css).toMatch(/\.kd-plan-strip\.kd-works-in\s*\{[^}]*flex-wrap:\s*nowrap/);
    expect(css).toMatch(/\.kd-works-in-folder\s*\{[^}]*white-space:\s*nowrap/);
    expect(css).toMatch(/\.kd-works-in-folder > strong,\s*\.kd-works-in-where\s*\{[^}]*text-overflow:\s*ellipsis/);
  });

  it("collapses History, Pulls, YourPull, PR tabs, Review and PlanPane below 960px", () => {
    expect(read("../../src/renderer/history/history.css")).toMatch(
      /@media\s*\(\s*max-width:\s*959px\s*\)\s*\{[\s\S]*?\.kd-history\b/,
    );
    const pulls = read("../../src/renderer/pulls/pulls.css");
    for (const selector of [
      ".kd-pulls",
      ".kd-yours-body",
      ".kd-yours-side",
      ".kd-overview",
      ".kd-threads",
      ".kd-chapters",
    ]) {
      expect(pulls).toMatch(new RegExp(`@media\\s*\\(\\s*max-width:\\s*959px\\s*\\)\\s*\\{[\\s\\S]*?\\${selector}\\b`));
    }
    expect(read("../../src/renderer/review/review.css")).toMatch(
      /@media\s*\(\s*max-width:\s*959px\s*\)\s*\{[\s\S]*?\.kd-review-body\b[\s\S]*?\.kd-review-files\b/,
    );
    expect(read("../../src/renderer/chat/chat.css")).toMatch(
      /@media\s*\(\s*max-width:\s*959px\s*\)\s*\{[\s\S]*?\.kd-plan-pane\b/,
    );
  });
});
