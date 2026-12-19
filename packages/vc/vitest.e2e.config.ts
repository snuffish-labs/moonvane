import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * End-to-end tests: vc's real server with Klådler's page in headless Chrome (`npm run test:e2e`, after `npm run build`
 * here and at the repository root).
 */
export default defineConfig({
  // Tests run @kladler/core from its source, so it needs no build first.
  resolve: {
    alias: [
      { find: /^@kladler\/core$/, replacement: fileURLToPath(new URL("../core/src/index.ts", import.meta.url)) },
      {
        find: /^@kladler\/core\/protocol$/,
        replacement: fileURLToPath(new URL("../core/src/protocol.ts", import.meta.url)),
      },
    ],
  },
  test: {
    include: ["tests/e2e/**/*.e2e.ts"],
    environment: "node",
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
