// Checks the renderer's JavaScript, as `npm run build` wrote it to dist/renderer/assets, against the bundle budgets in
// perf-budgets.json (decision 0021). Prints the sizes as a Markdown table, which CI adds to the job summary, and exits
// 1 when either is over its budget.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { budgetCheck, budgetsOf, finish } from "./perf-budget.ts";

/** The report for the build in `root`: a Markdown table of sizes and budgets, and each budget the build is over. */
export function bundleCheck(root: string): { report: string; problems: string[] } {
  const budget = budgetsOf(root, "bundle", ["totalJsBytes", "largestChunkBytes"]);
  const assets = join(root, "dist/renderer/assets");
  const chunks = readdirSync(assets)
    .filter((file) => file.endsWith(".js"))
    .map((file) => ({ file, bytes: statSync(join(assets, file)).size }));
  const largest = chunks.reduce((a, b) => (b.bytes > a.bytes ? b : a), { file: "none", bytes: 0 });
  const total = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0);
  const rows = [
    { name: `Total JS (${chunks.length} files)`, value: total, limit: budget.totalJsBytes },
    { name: `Largest chunk (${largest.file})`, value: largest.bytes, limit: budget.largestChunkBytes },
  ];
  return budgetCheck("Renderer bundle", "bytes", rows, (bytes) => `${(bytes / 1000).toFixed(1)} kB`);
}

if (import.meta.main) finish(bundleCheck(process.cwd()));
