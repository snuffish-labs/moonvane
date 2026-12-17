// What the budget scripts (bundle, startup, memory) share, per decision 0021: reading their numbers and budgets, the
// Markdown table CI adds to the job summary, and failing when a number is over its budget.

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The named numbers in `json`, or an error naming `what` when one is missing or not a number. */
export function numbersOf<K extends string>(json: unknown, names: readonly K[], what: string): Record<K, number> {
  const fields = new Map(typeof json === "object" && json !== null ? Object.entries(json) : []);
  const numbers = names.map((name) => [name, fields.get(name)] as const);
  if (numbers.every(([, value]) => typeof value === "number")) {
    return Object.fromEntries(numbers) as Record<K, number>;
  }
  throw new Error(`${what} needs ${names.join(" and ")}, all numbers`);
}

/** The budgets under `key` in `root`'s perf-budgets.json. */
export function budgetsOf<K extends string>(root: string, key: string, names: readonly K[]): Record<K, number> {
  const budgets: unknown = JSON.parse(readFileSync(join(root, "perf-budgets.json"), "utf8"));
  const section = new Map(typeof budgets === "object" && budgets !== null ? Object.entries(budgets) : []).get(key);
  return numbersOf(section, names, `perf-budgets.json's ${key}`);
}

interface Row {
  name: string;
  value: number;
  limit: number;
}

/**
 * A table of each row's value beside its budget, shown with `show`, under `heading` (the table's first column), and a
 * problem for each row over its budget, in `unit`s so it is exact.
 */
export function budgetCheck(
  heading: string,
  unit: string,
  rows: readonly Row[],
  show: (value: number) => string,
): { report: string; problems: string[] } {
  const report = [
    `| ${heading} | Measured | Budget |`,
    "| --- | --- | --- |",
    ...rows.map((row) => `| ${row.name} | ${show(row.value)} | ${show(row.limit)} |`),
  ].join("\n");
  const problems = rows
    .filter((row) => row.value > row.limit)
    .map((row) => `${row.name} is ${row.value} ${unit}, over its budget of ${row.limit} in perf-budgets.json`);
  return { report, problems };
}

/** Prints the table for the job summary and each problem, and exits 1 when there is one. */
export function finish({ report, problems }: { report: string; problems: string[] }): void {
  process.stdout.write(`${report}\n`);
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  if (problems.length > 0) process.exit(1);
}
