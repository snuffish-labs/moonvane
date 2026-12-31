import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deal, secondsOf } from "../visual/deal.js";

const files = readdirSync("tests/visual")
  .filter((name) => name.endsWith(".visual.test.ts"))
  .map((name) => `/repo/tests/visual/${name}`);

describe("deal", () => {
  it("gives every file to one job, in whatever order they come", () => {
    const jobs = deal(files, 10);
    expect(jobs.flat().sort()).toEqual([...files].sort());
    expect(deal([...files].reverse(), 10)).toEqual(jobs);
  });

  it("gives the jobs about the same time", () => {
    const seconds = deal(files, 10).map((job) => job.reduce((sum, file) => sum + secondsOf(file), 0));
    expect(Math.max(...seconds) / Math.min(...seconds)).toBeLessThan(1.1);
  });

  it("counts a file it has no time for as an average one", () => {
    const [one, two] = deal([...files, "/repo/tests/visual/new.visual.test.ts"], 2);
    expect([...(one ?? []), ...(two ?? [])]).toContain("/repo/tests/visual/new.visual.test.ts");
    expect(secondsOf("/repo/tests/visual/new.visual.test.ts")).toBeGreaterThan(1);
  });
});
