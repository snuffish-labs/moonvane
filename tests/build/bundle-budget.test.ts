import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bundleCheck } from "../../scripts/bundle-budget.ts";

function build(budgets: unknown, assets: Record<string, number>, initial: readonly string[] = ["index-a.js"]): string {
  const root = mkdtempSync(join(tmpdir(), "bundle-budget-"));
  writeFileSync(join(root, "perf-budgets.json"), JSON.stringify(budgets));
  const dir = join(root, "dist/renderer/assets");
  mkdirSync(join(dir, "highlight"), { recursive: true });
  for (const [file, bytes] of Object.entries(assets)) writeFileSync(join(dir, file), "x".repeat(bytes));
  const [entry, ...preloads] = initial;
  const html = [
    entry ? `<script type="module" src="/assets/${entry}"></script>` : "",
    ...preloads.map((file) => `<link rel="modulepreload" href="/assets/${file}">`),
  ].join("\n");
  writeFileSync(join(root, "dist/renderer/index.html"), html);
  return root;
}

const budgets = {
  bundle: { totalJsBytes: 1000, largestChunkBytes: 600, highlightJsBytes: 900, initialPaintJsBytes: 600 },
};

describe("bundleCheck", () => {
  it("reports initial paint, total JS, the largest chunk and syntax colours apart, ignoring other assets", () => {
    const root = build(
      budgets,
      {
        "index-a.js": 500,
        "View-b.js": 300,
        "index-c.css": 5000,
        "font.woff2": 5000,
        "highlight/csharp-d.js": 400,
        "highlight/core-e.js": 200,
      },
      ["index-a.js"],
    );
    expect(bundleCheck(root)).toEqual({
      report: [
        "| Renderer bundle | Measured | Budget |",
        "| --- | --- | --- |",
        "| Initial paint JS (1 files) | 0.5 kB | 0.6 kB |",
        "| Total JS (2 files) | 0.8 kB | 1.0 kB |",
        "| Largest chunk (index-a.js) | 0.5 kB | 0.6 kB |",
        "| Syntax colours (2 files) | 0.6 kB | 0.9 kB |",
      ].join("\n"),
      problems: [],
    });
  });

  it("names each budget the build is over", () => {
    const root = build(
      budgets,
      {
        "index-a.js": 500,
        "View-b.js": 600,
        "highlight/tsx-c.js": 700,
        "highlight/csharp-d.js": 300,
      },
      ["index-a.js", "View-b.js"],
    );
    expect(bundleCheck(root).problems).toEqual([
      "Initial paint JS (2 files) is 1100 bytes, over its budget of 600 in perf-budgets.json",
      "Total JS (2 files) is 1100 bytes, over its budget of 1000 in perf-budgets.json",
      "Largest chunk (tsx-c.js) is 700 bytes, over its budget of 600 in perf-budgets.json",
      "Syntax colours (2 files) is 1000 bytes, over its budget of 900 in perf-budgets.json",
    ]);
  });

  it("passes a build exactly at its budgets", () => {
    const root = build(budgets, { "index-a.js": 600, "View-b.js": 400 });
    expect(bundleCheck(root).problems).toEqual([]);
  });

  it("fails loudly when perf-budgets.json has no bundle budget", () => {
    const root = build({ startup: {} }, { "index-a.js": 1 });
    expect(() => bundleCheck(root)).toThrow(
      "perf-budgets.json's bundle needs totalJsBytes and largestChunkBytes and highlightJsBytes and initialPaintJsBytes",
    );
  });
});
