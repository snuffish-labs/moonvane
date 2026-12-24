import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";

export default defineConfig({
  test: {
    coverage: coverage({ lines: 90, statements: 88, functions: 89, branches: 84 }),
  },
});
