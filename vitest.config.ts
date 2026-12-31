import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import seconds from "./tests/seconds.json" with { type: "json" };
import { byTime } from "./vitest.by-time.ts";
import { coverage } from "./vitest.coverage.ts";
import { ownGit } from "./vitest.git.ts";

/** How long a file took in CI, a package's too. Only the long ones are listed: the others take about half a second each. */
export const secondsOf = (file: string): number =>
  (seconds as Record<string, number>)[file.slice(file.lastIndexOf("/tests/") + 7).replace(/\.test\.tsx?$/, "")] ?? 0.5;

export default defineConfig({
  // vc's source (in the needs-you tests) runs @moonvane/core from its source too, so it needs no build first.
  resolve: {
    // The iPhone app has a React of its own, and iOS's parts are played by stand-ins.
    dedupe: ["react", "react-dom"],
    alias: [
      {
        find: /^(react-native|react-native-webview|react-native-safe-area-context|expo-camera|expo-file-system)$/,
        replacement: fileURLToPath(new URL("apps/iphone/tests/native.tsx", import.meta.url)),
      },
      { find: /^@moonvane\/dsl$/, replacement: fileURLToPath(new URL("packages/dsl/src/index.ts", import.meta.url)) },
      { find: /^@moonvane\/core$/, replacement: fileURLToPath(new URL("packages/core/src/index.ts", import.meta.url)) },
      {
        find: /^@moonvane\/core\/protocol$/,
        replacement: fileURLToPath(new URL("packages/core/src/protocol.ts", import.meta.url)),
      },
      {
        find: /^@moonvane\/core\/json-file$/,
        replacement: fileURLToPath(new URL("packages/core/src/json-file.ts", import.meta.url)),
      },
    ],
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}", "apps/iphone/tests/**/*.test.{ts,tsx}"],
    // The smoke test launches the built app and needs a display (`npm run test:smoke`); the visual checks need the
    // built gallery and a Chromium (`npm run test:visual`).
    exclude: ["tests/smoke/**", "tests/visual/**"],
    environment: "node",
    env: ownGit,
    sequence: { sequencer: byTime(secondsOf) },
    setupFiles: ["tests/helpers/default-keys.ts"],
    coverage: coverage({ lines: 91, statements: 90, functions: 87, branches: 87 }),
  },
});
