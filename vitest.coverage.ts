// Coverage runs only when asked for (`--coverage`, as CI does; decision 0036), so `npm test` stays as fast as it was.
export function coverage(thresholds: { lines: number; statements: number; functions: number; branches: number }) {
  return {
    provider: "v8" as const,
    // The .cts preloads are left out: V8's remapper can't parse them, and tests/preload/preload.test.ts checks them.
    include: ["src/**/*.{ts,tsx}"],
    reporter: ["text-summary"],
    thresholds,
  };
}
