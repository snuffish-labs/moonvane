import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/visual/**/*.visual.test.ts"],
    environment: "node",
    // Each test drives a real browser over the whole gallery: 3 seconds alone, and over 15 beside the other files.
    testTimeout: 60_000,
    // A busy runner can take over 2 seconds for one look at the page, and a poll gives up after 1 unless told otherwise.
    expect: { poll: { timeout: 10_000 } },
    // How many `it.concurrent` tests of a file run at once. More of them slow the files beside it.
    maxConcurrency: 2,
  },
});
