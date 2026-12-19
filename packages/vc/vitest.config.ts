import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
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
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    environment: "node",
    restoreMocks: true,
  },
});
