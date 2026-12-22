import { describe, expect, it } from "vitest";
import { isTestCommand, testCounts } from "../../src/shared/test-runs.js";

// Each sample is the end of what the runner really prints.
describe("testCounts", () => {
  it.each([
    [
      "vitest",
      " Test Files  1 failed | 3 passed (4)\n      Tests  2 failed | 816 passed | 1 skipped (819)\n   Duration  5s",
      816,
      2,
    ],
    [
      "vitest in colour",
      "\x1b[2m      Tests \x1b[22m \x1b[1m\x1b[32m212 passed\x1b[39m\x1b[22m\x1b[90m (212)\x1b[39m",
      212,
      0,
    ],
    [
      "jest",
      "Test Suites: 1 failed, 1 passed, 2 total\nTests:       1 failed, 2 passed, 3 total\nSnapshots:   0 total",
      2,
      1,
    ],
    [
      "pytest",
      "FAILED test_x.py::test_b - assert 0\n========================= 1 failed, 4 passed in 0.02s ==========================",
      4,
      1,
    ],
    ["pytest -q", "..\n2 passed in 0.01s", 2, 0],
    [
      "cargo, over its crates",
      "test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s",
      4,
      1,
    ],
    ["Playwright", "  1 failed\n    [chromium] › cart.spec.ts:3:1 › total \n  3 passed (5.1s)", 3, 1],
    ["node --test", "# tests 2\n# suites 0\n# pass 1\n# fail 1\n# cancelled 0", 1, 1],
  ])("reads %s", (_, output, passed, failed) => {
    expect(testCounts(output)).toEqual({ passed, failed });
  });

  it.each([
    ["go test, which doesn't count", "ok  \tx\t0.002s"],
    ["a line for one file", " ✓ tests/cart.test.ts (4 tests) 12ms\n ✓ cart 4 passed"],
    ["prose", "All 212 passed, as far as I can see."],
    ["nothing", ""],
    ["a retry, which prints two summaries", " Tests  1 failed | 211 passed (212)\n Tests  212 passed (212)"],
    ["node --test over two packages", "# pass 1\n# fail 1\n# pass 4\n# fail 0"],
    ["cargo with crates cut away", "test result: ok. 3 passed; 0 failed\n…\ntest result: ok. 1 passed; 0 failed"],
    ["a file that didn't load", " Test Files  1 failed | 30 passed (31)\n      Tests  212 passed (212)"],
    ["a suite that didn't load", "Test Suites: 1 failed, 2 passed, 3 total\nTests:       9 passed, 9 total"],
    ["an error between tests", "3 passed, 1 error in 0.10s"],
  ])("has no count for %s", (_, output) => {
    expect(testCounts(output)).toBeNull();
  });

  it("takes a script or runner by name as a test command, and no other", () => {
    expect(["npm test -- cart", "npx vitest run", "node --test", "cd api && go test ./..."].every(isTestCommand)).toBe(
      true,
    );
    expect(["npm run typecheck", "npm run verify", "git status"].some(isTestCommand)).toBe(false);
  });
});
