import { defineConfig } from "vitest/config";
import { byTime } from "./vitest.by-time.ts";
import { secondsOf } from "./vitest.config.ts";

// The tests of `npm run check`: MoonVane's and every package's in one run, so a long file of one leaves no core idle while
// the others wait. CI runs the suites apart, with fewer workers: with one per core, tests there ran out of time.
export default defineConfig({
  test: {
    projects: ["vitest.config.ts", "packages/*/vitest.config.ts"],
    maxWorkers: "100%",
    sequence: { sequencer: byTime(secondsOf) },
  },
});
