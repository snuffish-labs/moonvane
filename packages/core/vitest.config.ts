import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";

export default defineConfig({
  test: {
    coverage: coverage({ lines: 87, statements: 85, functions: 84, branches: 78 }),
  },
});
