import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/smoke/**/*.smoke.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    // One app at a time: the launch times one file measures would count the other's work.
    fileParallelism: false,
  },
});
