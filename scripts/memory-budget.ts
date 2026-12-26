// Checks the memory the smoke test wrote to dist/perf/memory.json, once the relaunched app's sessions are idle,
// against the memory budgets in perf-budgets.json (decision 0021). Prints it as a Markdown table, which CI adds to the
// job summary, and exits 1 when any is over its budget.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { budgetCheck, budgetsOf, finish, numbersOf } from "./perf-budget.ts";

const NAMES = ["mainBytes", "rendererBytes", "perSessionBytes", "multiSessionBytes"] as const;

/** The report for the smoke test's run in `root`: a Markdown table of memory and budgets, and each budget it is over. */
export function memoryCheck(root: string): { report: string; problems: string[] } {
  const budget = budgetsOf(root, "memory", NAMES);
  const file = "dist/perf/memory.json";
  const measured = numbersOf(JSON.parse(readFileSync(join(root, file), "utf8")), NAMES, file);
  const rows = [
    { name: "Main", value: measured.mainBytes, limit: budget.mainBytes },
    { name: "The window's renderer", value: measured.rendererBytes, limit: budget.rendererBytes },
    { name: "Per session (the session host)", value: measured.perSessionBytes, limit: budget.perSessionBytes },
    { name: "Two sessions (the session host)", value: measured.multiSessionBytes, limit: budget.multiSessionBytes },
  ];
  return budgetCheck("Memory", "bytes", rows, (bytes) => `${(bytes / 1_000_000).toFixed(1)} MB`);
}

if (import.meta.main) finish(memoryCheck(process.cwd()));
