// Checks the renderer's JavaScript, as `npm run build` wrote it to dist/renderer/assets, against the bundle budgets in
// perf-budgets.json (decision 0021). Prints the sizes as a Markdown table, which CI adds to the job summary, and exits
// 1 when one is over its budget. The total has none (decision 2176): it goes to dist/perf for the trend on main.

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { budgetCheck, budgetsOf, finish } from "./perf-budget.ts";

/** Asset paths (relative to `dist/renderer`) loaded on initial window boot from `index.html`. */
export function initialPaintAssets(html: string): string[] {
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map((m) => m[1] ?? "");
  const preloads = [...html.matchAll(/<link\b[^>]*>/gi)]
    .filter((m) => /\brel=["']modulepreload["']/i.test(m[0]))
    .map((m) => m[0].match(/\bhref=["']([^"']+)["']/i)?.[1] ?? "")
    .filter(Boolean);
  return [...new Set([...scripts, ...preloads])]
    .map((asset) => asset.replace(/^\//, ""))
    .filter((asset) => asset.endsWith(".js"));
}

/**
 * The report for the build in `root`: a Markdown table of sizes and budgets, each budget the build is over, and the
 * renderer's total JS, which has no budget.
 */
export function bundleCheck(root: string): { report: string; problems: string[]; totalJsBytes: number } {
  const budget = budgetsOf(root, "bundle", [
    "largestChunkBytes",
    "highlightJsBytes",
    "terminalJsBytes",
    "initialPaintJsBytes",
  ]);
  const chunksIn = (dir: string) =>
    readdirSync(dir)
      .filter((file) => file.endsWith(".js"))
      .map((file) => ({ file, bytes: statSync(join(dir, file)).size }));
  const sum = (list: { bytes: number }[]) => list.reduce((total, chunk) => total + chunk.bytes, 0);
  const renderer = join(root, "dist/renderer");
  const assets = join(renderer, "assets");
  const chunks = chunksIn(assets);
  const initialFiles = initialPaintAssets(readFileSync(join(renderer, "index.html"), "utf8"));
  const initialPaint = initialFiles.map((file) => ({ bytes: statSync(join(renderer, file)).size }));
  // Shiki and its grammars (decision 0024) load only when code is first coloured, so they have a budget of their own.
  const highlight = chunksIn(join(assets, "highlight"));
  // xterm.js comes as one file, larger than any other, and loads with the first terminal you open (decision 2393).
  const terminal = chunksIn(join(assets, "terminal"));
  const largest = [...chunks, ...highlight].reduce((a, b) => (b.bytes > a.bytes ? b : a), { file: "none", bytes: 0 });
  const rows = [
    {
      name: `Initial paint JS (${initialPaint.length} files)`,
      value: sum(initialPaint),
      limit: budget.initialPaintJsBytes,
    },
    { name: `Largest chunk (${largest.file})`, value: largest.bytes, limit: budget.largestChunkBytes },
    { name: `Syntax colours (${highlight.length} files)`, value: sum(highlight), limit: budget.highlightJsBytes },
    { name: `Terminal (${terminal.length} files)`, value: sum(terminal), limit: budget.terminalJsBytes },
  ];
  const show = (bytes: number) => `${(bytes / 1000).toFixed(1)} kB`;
  const { report, problems } = budgetCheck("Renderer bundle", "bytes", rows, show);
  const totalJsBytes = sum(chunks);
  const total = `| Total JS (${chunks.length} files) | ${show(totalJsBytes)} | only reported |`;
  return { report: `${report}\n${total}`, problems, totalJsBytes };
}

if (import.meta.main) {
  const check = bundleCheck(process.cwd());
  mkdirSync("dist/perf", { recursive: true });
  writeFileSync("dist/perf/bundle.json", JSON.stringify({ totalJsBytes: check.totalJsBytes }));
  finish(check);
}
