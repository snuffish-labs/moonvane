import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deal } from "../../vitest.by-time.js";
import { secondsOf } from "../../vitest.config.js";
import { secondsOf as visualSecondsOf } from "../../vitest.visual.config.js";

const visual = globSync("tests/visual/*.visual.test.ts");
const unit = globSync("tests/**/*.test.{ts,tsx}").filter((file) => !/^tests\/(visual|smoke)\//.test(file));

describe.each([
  { suite: "visual", files: visual, jobs: 12, secondsOf: visualSecondsOf },
  { suite: "unit", files: unit, jobs: 5, secondsOf },
])("deal, for the $suite tests", ({ files: names, jobs: count, secondsOf }) => {
  const files = names.map((name) => `/repo/${name}`);

  it("gives every file to one job, in whatever order they come", () => {
    const jobs = deal(files, count, secondsOf);
    expect(jobs.flat().sort()).toEqual([...files].sort());
    expect(deal([...files].reverse(), count, secondsOf)).toEqual(jobs);
  });

  it("gives the jobs about the same time", () => {
    const seconds = deal(files, count, secondsOf).map((job) => job.reduce((sum, file) => sum + secondsOf(file), 0));
    expect(Math.max(...seconds) / Math.min(...seconds)).toBeLessThan(1.1);
  });

  it("deals out a file it has no time for", () => {
    const file = "/repo/tests/visual/new.visual.test.ts";
    expect(deal([...files, file], 2, secondsOf).flat()).toContain(file);
    expect(secondsOf(file)).toBeGreaterThan(0);
  });
});

it("knows the times of long files in both suites", () => {
  expect(secondsOf("/repo/tests/renderer/app.test.tsx")).toBeGreaterThan(20);
  expect(visualSecondsOf("/repo/tests/visual/compare-chat.visual.test.ts")).toBeGreaterThan(20);
});
