import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/visual/**/*.visual.test.ts"],
    environment: "node",
    // Each test drives a real browser over the whole gallery, which takes seconds on CI's two cores.
    testTimeout: 15_000,
  },
});
