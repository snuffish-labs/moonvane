import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/visual/**/*.visual.test.ts"],
    environment: "node",
  },
});
