import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";

export default defineConfig({
  test: {
    coverage: coverage({ lines: 84, statements: 82, functions: 81, branches: 75 }),
  },
});
