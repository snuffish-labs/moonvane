import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { startupCheck } from "../../scripts/startup-budget.ts";

function run(budgets: unknown, startup: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "startup-budget-"));
  writeFileSync(join(root, "perf-budgets.json"), JSON.stringify(budgets));
  mkdirSync(join(root, "dist/perf"), { recursive: true });
  writeFileSync(join(root, "dist/perf/startup.json"), JSON.stringify(startup));
  return root;
}

const budgets = { bundle: {}, startup: { windowShownMs: 1800, sessionsReadyMs: 2250, warmSessionMs: 500 } };

describe("startupCheck", () => {
  it("reports all startup times beside their budgets", () => {
    const root = run(budgets, { windowShownMs: 855, sessionsReadyMs: 1088, warmSessionMs: 45 });
    expect(startupCheck(root)).toEqual({
      report: [
        "| Startup | Measured | Budget |",
        "| --- | --- | --- |",
        "| Window shown | 855 ms | 1800 ms |",
        "| Resumed sessions ready | 1088 ms | 2250 ms |",
        "| Second session (warm pool) | 45 ms | 500 ms |",
      ].join("\n"),
      problems: [],
    });
  });

  it("names each budget a slow start is over", () => {
    const root = run(budgets, { windowShownMs: 3855, sessionsReadyMs: 4088, warmSessionMs: 850 });
    expect(startupCheck(root).problems).toEqual([
      "Window shown is 3855 ms, over its budget of 1800 in perf-budgets.json",
      "Resumed sessions ready is 4088 ms, over its budget of 2250 in perf-budgets.json",
      "Second session (warm pool) is 850 ms, over its budget of 500 in perf-budgets.json",
    ]);
  });

  it("passes a start exactly at its budgets", () => {
    const root = run(budgets, { windowShownMs: 1800, sessionsReadyMs: 2250, warmSessionMs: 500 });
    expect(startupCheck(root).problems).toEqual([]);
  });

  it("fails loudly when perf-budgets.json has no startup budget", () => {
    const root = run({ bundle: {} }, { windowShownMs: 1, sessionsReadyMs: 1, warmSessionMs: 1 });
    expect(() => startupCheck(root)).toThrow(
      "perf-budgets.json's startup needs windowShownMs and sessionsReadyMs and warmSessionMs",
    );
  });

  it("fails loudly when the smoke test wrote no times", () => {
    const root = run(budgets, {});
    expect(() => startupCheck(root)).toThrow(
      "dist/perf/startup.json needs windowShownMs and sessionsReadyMs and warmSessionMs",
    );
  });
});
