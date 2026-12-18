import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("responsive CSS breakpoints", () => {
  it("folds vc's docked inspector via @container pane rather than a viewport @media (max-width: 1199px) query", () => {
    const css = read("../packages/vc/src/web/styles/app.css");
    expect(css).not.toMatch(/@media\s*\(\s*max-width:\s*1199px\s*\)/);
    expect(css).toMatch(/\.pane\s*\{[^}]*container:\s*pane\s*\/\s*inline-size/);
    expect(css).toMatch(/@container\s+pane\s*\(\s*max-width:\s*767px\s*\)\s*\{[\s\S]*?\.inspector\.sfoot/);
  });

  it("collapses History, Pulls, YourPull, PR tabs, Review and PlanPane below 960px", () => {
    expect(read("../src/renderer/history/history.css")).toMatch(
      /@media\s*\(\s*max-width:\s*959px\s*\)\s*\{[\s\S]*?\.kd-history\b/,
    );
    const pulls = read("../src/renderer/pulls/pulls.css");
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
    expect(read("../src/renderer/review/review.css")).toMatch(
      /@media\s*\(\s*max-width:\s*959px\s*\)\s*\{[\s\S]*?\.kd-review-body\b[\s\S]*?\.kd-review-files\b/,
    );
    expect(read("../src/renderer/chat/chat.css")).toMatch(
      /@media\s*\(\s*max-width:\s*959px\s*\)\s*\{[\s\S]*?\.kd-plan-pane\b/,
    );
  });
});
