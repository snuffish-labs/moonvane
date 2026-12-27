import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { memoryCheck } from "../../scripts/memory-budget.ts";

function run(budgets: unknown, memory: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "memory-budget-"));
  writeFileSync(join(root, "perf-budgets.json"), JSON.stringify(budgets));
  mkdirSync(join(root, "dist/perf"), { recursive: true });
  writeFileSync(join(root, "dist/perf/memory.json"), JSON.stringify(memory));
  return root;
}

const budgets = {
  startup: {},
  memory: {
    mainBytes: 350_000_000,
    rendererBytes: 250_000_000,
    perSessionBytes: 300_000_000,
    multiSessionBytes: 350_000_000,
  },
};

describe("memoryCheck", () => {
  it("reports main, the window's renderer, one session and two sessions beside their budgets", () => {
    const root = run(budgets, {
      mainBytes: 239_784_000,
      rendererBytes: 163_086_000,
      perSessionBytes: 192_741_000,
      multiSessionBytes: 220_000_000,
    });
    expect(memoryCheck(root)).toEqual({
      report: [
        "| Memory | Measured | Budget |",
        "| --- | --- | --- |",
        "| Main | 239.8 MB | 350.0 MB |",
        "| The window's renderer | 163.1 MB | 250.0 MB |",
        "| Per session (the session host) | 192.7 MB | 300.0 MB |",
        "| Two sessions (the session host) | 220.0 MB | 350.0 MB |",
      ].join("\n"),
      problems: [],
    });
  });

  it("names a session that holds 200 MB more than its budget allows", () => {
    const root = run(budgets, {
      mainBytes: 239_784_000,
      rendererBytes: 163_086_000,
      perSessionBytes: 392_741_000,
      multiSessionBytes: 220_000_000,
    });
    expect(memoryCheck(root).problems).toEqual([
      "Per session (the session host) is 392741000 bytes, over its budget of 300000000 in perf-budgets.json",
    ]);
  });

  it("passes memory exactly at its budgets", () => {
    const root = run(budgets, budgets.memory);
    expect(memoryCheck(root).problems).toEqual([]);
  });

  it("fails loudly when perf-budgets.json has no memory budget", () => {
    const root = run({ startup: {} }, budgets.memory);
    expect(() => memoryCheck(root)).toThrow(
      "perf-budgets.json's memory needs mainBytes and rendererBytes and perSessionBytes and multiSessionBytes",
    );
  });

  it("fails loudly when the smoke test wrote no numbers", () => {
    const root = run(budgets, { mainBytes: 1 });
    expect(() => memoryCheck(root)).toThrow(
      "dist/perf/memory.json needs mainBytes and rendererBytes and perSessionBytes and multiSessionBytes",
    );
  });
});
