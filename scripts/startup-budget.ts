// Checks the startup times the smoke test wrote to dist/perf/startup.json against the startup budgets in
// perf-budgets.json (decision 0021). Prints the times as a Markdown table, which CI adds to the job summary, and exits
// 1 when either is over its budget.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { budgetCheck, budgetsOf, finish, numbersOf } from "./perf-budget.ts";

const NAMES = ["windowShownMs", "sessionsReadyMs", "warmSessionMs"] as const;

/** The report for the smoke test's run in `root`: a Markdown table of times and budgets, and each budget it is over. */
export function startupCheck(root: string): { report: string; problems: string[] } {
  const budget = budgetsOf(root, "startup", NAMES);
  const file = "dist/perf/startup.json";
  const measured = numbersOf(JSON.parse(readFileSync(join(root, file), "utf8")), NAMES, file);
  const rows = [
    { name: "Window shown", value: measured.windowShownMs, limit: budget.windowShownMs },
    { name: "Resumed sessions ready", value: measured.sessionsReadyMs, limit: budget.sessionsReadyMs },
    { name: "Second session (warm pool)", value: measured.warmSessionMs, limit: budget.warmSessionMs },
  ];
  return budgetCheck("Startup", "ms", rows, (ms) => `${ms} ms`);
}

if (import.meta.main) finish(startupCheck(process.cwd()));
