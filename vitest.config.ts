import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    // The smoke test launches the built app and needs a display: `npm run test:smoke`.
    exclude: ["tests/smoke/**"],
    environment: "node",
  },
});
