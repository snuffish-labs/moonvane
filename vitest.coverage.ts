// Coverage runs only when asked for (`--coverage`, as CI does; decision 0036), so `npm test` stays as fast as it was.
export function coverage(thresholds: { lines: number; statements: number; functions: number; branches: number }) {
  return {
    provider: "v8" as const,
    // The .cts preloads are left out: V8's remapper can't parse them, and tests/preload/preload.test.ts checks them.
    include: ["src/**/*.{ts,tsx}"],
    // The example's made-up data and its page, which only run in a browser: the visual and smoke tests play them.
    exclude: ["src/renderer/example/**"],
    reporter: ["text-summary"],
    // One part of a suite (`--shard`) reaches only some of the code. The parts' reports together are held to the floors.
    thresholds: process.argv.some((arg) => arg.startsWith("--shard")) ? {} : thresholds,
  };
}
