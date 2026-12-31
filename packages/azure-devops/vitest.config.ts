import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";
import { ownGit } from "../../vitest.git.ts";

export default defineConfig({
  // Tests run @moonvane/core and @moonvane/pulls from their source, so they need no build first.
  resolve: {
    alias: [
      { find: /^@moonvane\/core$/, replacement: fileURLToPath(new URL("../core/src/index.ts", import.meta.url)) },
      { find: /^@moonvane\/pulls$/, replacement: fileURLToPath(new URL("../pulls/src/index.ts", import.meta.url)) },
      {
        find: /^@moonvane\/pulls\/protocol$/,
        replacement: fileURLToPath(new URL("../pulls/src/protocol.ts", import.meta.url)),
      },
      {
        find: /^@moonvane\/core\/json-file$/,
        replacement: fileURLToPath(new URL("../core/src/json-file.ts", import.meta.url)),
      },
    ],
  },
  test: {
    env: ownGit,
    include: ["tests/**/*.test.ts"],
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    testTimeout: 20_000,
    coverage: coverage({ lines: 96, statements: 93, functions: 93, branches: 86 }),
  },
});
