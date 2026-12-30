// How this run's performance numbers (dist/perf) compare with the merge queue's last green runs, whose perf artifacts CI
// saves under a folder, one subfolder per run (decision 0021). Prints a Markdown table for the job summary: each
// number, its median over those runs, and this run's change. It only reports: a trend never fails the build.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Every number in a run's perf folder, named by file and key, such as `startup.windowShownMs`. */
function numbersIn(dir: string): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const file of readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()) {
    const json: unknown = JSON.parse(readFileSync(join(dir, file), "utf8"));
    if (typeof json !== "object" || json === null) throw new Error(`${join(dir, file)} is not a JSON object`);
    for (const [key, value] of Object.entries(json)) {
      if (typeof value === "number") numbers.set(`${file.slice(0, -".json".length)}.${key}`, value);
    }
  }
  return numbers;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const middle = sorted.length % 2 === 1 ? sorted.slice(half, half + 1) : sorted.slice(half - 1, half + 1);
  return middle.reduce((sum, value) => sum + value, 0) / middle.length;
}

function show(name: string, value: number): string {
  if (name.endsWith("Bytes")) return `${(value / 1_000_000).toFixed(1)} MB`;
  if (name.endsWith("Ms")) return `${Math.round(value)} ms`;
  return String(value);
}

/** The table for this run's numbers in `current` against the runs saved in `history`, one folder per run. */
export function trendReport(current: string, history: string): string {
  const runs = existsSync(history)
    ? readdirSync(history, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => numbersIn(join(history, entry.name)))
    : [];
  const rows = [...numbersIn(current)].map(([name, value]) => {
    const earlier = runs.flatMap((run) => run.get(name) ?? []);
    if (earlier.length === 0) return `| ${name} | ${show(name, value)} | none yet | |`;
    const mid = median(earlier);
    const change = ((value - mid) / mid) * 100;
    const sign = change > 0 ? "+" : "";
    return `| ${name} | ${show(name, value)} | ${show(name, mid)} (${earlier.length} run${earlier.length === 1 ? "" : "s"}) | ${sign}${change.toFixed(1)} % |`;
  });
  return ["| Trend on main | This run | Median of earlier runs | Change |", "| --- | --- | --- | --- |", ...rows].join(
    "\n",
  );
}

if (import.meta.main) {
  const history = process.argv[2];
  if (!history) throw new Error("Usage: perf-trend.ts <folder of earlier runs' perf artifacts>");
  process.stdout.write(`${trendReport(join(process.cwd(), "dist/perf"), history)}\n`);
}
