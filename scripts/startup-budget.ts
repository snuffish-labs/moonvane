// Checks the startup times the smoke test wrote to dist/perf/startup.json against the startup budgets in
// perf-budgets.json (decision 0021). Prints the times as a Markdown table, which CI adds to the job summary, and exits
// 1 when either is over its budget.

import { readFileSync } from "node:fs";
import { join } from "node:path";

interface Startup {
  windowShownMs: number;
  sessionsReadyMs: number;
}

function parseStartup(json: unknown, what: string): Startup {
  if (
    typeof json === "object" &&
    json !== null &&
    "windowShownMs" in json &&
    typeof json.windowShownMs === "number" &&
    "sessionsReadyMs" in json &&
    typeof json.sessionsReadyMs === "number"
  ) {
    return { windowShownMs: json.windowShownMs, sessionsReadyMs: json.sessionsReadyMs };
  }
  throw new Error(`${what} needs windowShownMs and sessionsReadyMs, both numbers`);
}

/** The report for the smoke test's run in `root`: a Markdown table of times and budgets, and each budget it is over. */
export function startupCheck(root: string): { report: string; problems: string[] } {
  const budgets: unknown = JSON.parse(readFileSync(join(root, "perf-budgets.json"), "utf8"));
  const startup = typeof budgets === "object" && budgets !== null && "startup" in budgets ? budgets.startup : undefined;
  const budget = parseStartup(startup, "perf-budgets.json's startup");
  const measured = parseStartup(
    JSON.parse(readFileSync(join(root, "dist/perf/startup.json"), "utf8")),
    "dist/perf/startup.json",
  );
  const rows = [
    { name: "Window shown", ms: measured.windowShownMs, limit: budget.windowShownMs },
    { name: "Resumed sessions ready", ms: measured.sessionsReadyMs, limit: budget.sessionsReadyMs },
  ];
  const report = [
    "| Startup | Time | Budget |",
    "| --- | --- | --- |",
    ...rows.map((row) => `| ${row.name} | ${row.ms} ms | ${row.limit} ms |`),
  ].join("\n");
  const problems = rows
    .filter((row) => row.ms > row.limit)
    .map((row) => `${row.name} took ${row.ms} ms, over its budget of ${row.limit} in perf-budgets.json`);
  return { report, problems };
}

if (import.meta.main) {
  const { report, problems } = startupCheck(process.cwd());
  process.stdout.write(`${report}\n`);
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  if (problems.length > 0) process.exit(1);
}
