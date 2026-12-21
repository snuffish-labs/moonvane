import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";

export default defineConfig({
  test: {
    coverage: coverage({ lines: 86, statements: 83, functions: 82, branches: 76 }),
  },
});
