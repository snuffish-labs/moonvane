// Checks the renderer's JavaScript, as `npm run build` wrote it to dist/renderer/assets, against the bundle budgets in
// perf-budgets.json (decision 0021). Prints the sizes as a Markdown table, which CI adds to the job summary, and exits
// 1 when either is over its budget.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

interface BundleBudget {
  totalJsBytes: number;
  largestChunkBytes: number;
}

function parseBudget(json: unknown): BundleBudget {
  const bundle = typeof json === "object" && json !== null && "bundle" in json ? json.bundle : undefined;
  if (
    typeof bundle === "object" &&
    bundle !== null &&
    "totalJsBytes" in bundle &&
    typeof bundle.totalJsBytes === "number" &&
    "largestChunkBytes" in bundle &&
    typeof bundle.largestChunkBytes === "number"
  ) {
    return { totalJsBytes: bundle.totalJsBytes, largestChunkBytes: bundle.largestChunkBytes };
  }
  throw new Error("perf-budgets.json needs bundle.totalJsBytes and bundle.largestChunkBytes, both numbers");
}

/** The report for the build in `root`: a Markdown table of sizes and budgets, and each budget the build is over. */
export function bundleCheck(root: string): { report: string; problems: string[] } {
  const budget = parseBudget(JSON.parse(readFileSync(join(root, "perf-budgets.json"), "utf8")));
  const assets = join(root, "dist/renderer/assets");
  const chunks = readdirSync(assets)
    .filter((file) => file.endsWith(".js"))
    .map((file) => ({ file, bytes: statSync(join(assets, file)).size }));
  const largest = chunks.reduce((a, b) => (b.bytes > a.bytes ? b : a), { file: "none", bytes: 0 });
  const total = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0);
  const rows = [
    { name: `Total JS (${chunks.length} files)`, bytes: total, limit: budget.totalJsBytes },
    { name: `Largest chunk (${largest.file})`, bytes: largest.bytes, limit: budget.largestChunkBytes },
  ];
  const kb = (bytes: number) => `${(bytes / 1000).toFixed(1)} kB`;
  const report = [
    "| Renderer bundle | Size | Budget |",
    "| --- | --- | --- |",
    ...rows.map((row) => `| ${row.name} | ${kb(row.bytes)} | ${kb(row.limit)} |`),
  ].join("\n");
  const problems = rows
    .filter((row) => row.bytes > row.limit)
    .map((row) => `${row.name} is ${row.bytes} bytes, over its budget of ${row.limit} in perf-budgets.json`);
  return { report, problems };
}

if (import.meta.main) {
  const { report, problems } = bundleCheck(process.cwd());
  process.stdout.write(`${report}\n`);
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  if (problems.length > 0) process.exit(1);
}
