import { defineConfig } from "vitest/config";
import seconds from "./tests/visual/seconds.json" with { type: "json" };
import { byTime } from "./vitest.by-time.ts";

const known = Object.values(seconds);
const average = known.reduce((sum, one) => sum + one, 0) / known.length;

/** How long a file took in CI. A file that isn't in the list yet counts as an average one. */
export const secondsOf = (file: string): number =>
  (seconds as Record<string, number>)[file.slice(file.lastIndexOf("/") + 1, -".visual.test.ts".length)] ?? average;

export default defineConfig({
  test: {
    include: ["tests/visual/**/*.visual.test.ts"],
    environment: "node",
    sequence: { sequencer: byTime(secondsOf) },
    // Each test drives a real browser over the whole gallery: 3 seconds alone, and over 15 beside the other files.
    testTimeout: 60_000,
    // A busy runner can take over 2 seconds for one look at the page, and a poll gives up after 1 unless told otherwise.
    expect: { poll: { timeout: 10_000 } },
    // How many `it.concurrent` tests of a file run at once. More of them slow the files beside it.
    maxConcurrency: 2,
  },
});
