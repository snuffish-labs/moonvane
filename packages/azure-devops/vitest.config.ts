import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { coverage } from "../../vitest.coverage.ts";

export default defineConfig({
  // Tests run @kladler/core from its source, so it needs no build first.
  resolve: {
    alias: [
      { find: /^@kladler\/core$/, replacement: fileURLToPath(new URL("../core/src/index.ts", import.meta.url)) },
      {
        find: /^@kladler\/core\/json-file$/,
        replacement: fileURLToPath(new URL("../core/src/json-file.ts", import.meta.url)),
      },
    ],
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    coverage: coverage({ lines: 95, statements: 93, functions: 92, branches: 85 }),
  },
});
