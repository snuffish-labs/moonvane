import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";
import { ownGit } from "../../vitest.git.ts";

export default defineConfig({
  test: {
    env: ownGit,
    coverage: coverage({ lines: 90, statements: 88, functions: 89, branches: 84 }),
  },
});
