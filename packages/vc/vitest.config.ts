import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // Tests run @kladler/core from its source, so it needs no build first.
  resolve: { alias: { "@kladler/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    environment: "node",
    restoreMocks: true,
  },
});
