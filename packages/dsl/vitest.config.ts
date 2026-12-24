import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";

export default defineConfig({
  test: {
    coverage: coverage({ lines: 96, statements: 95, functions: 99, branches: 91 }),
  },
});
