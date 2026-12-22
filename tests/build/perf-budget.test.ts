import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { initialPaintAssets } from "../../scripts/bundle-budget.ts";
import { budgetCheck, budgetsOf, numbersOf } from "../../scripts/perf-budget.ts";

describe("perf-budget helpers", () => {
  it("parses required numeric fields and rejects missing or non-numeric values", () => {
    expect(numbersOf({ a: 1, b: 2 }, ["a", "b"], "test.json")).toEqual({ a: 1, b: 2 });
    expect(() => numbersOf({ a: 1, b: "2" }, ["a", "b"], "test.json")).toThrow("test.json needs a and b, all numbers");
    expect(() => numbersOf(null, ["a"], "test.json")).toThrow("test.json needs a, all numbers");
  });

  it("reads a named budget section from perf-budgets.json", () => {
    const root = mkdtempSync(join(tmpdir(), "perf-budget-"));
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "perf-budgets.json"), JSON.stringify({ startup: { warmSessionMs: 500 } }));
    expect(budgetsOf(root, "startup", ["warmSessionMs"])).toEqual({ warmSessionMs: 500 });
  });

  it("formats a markdown table and reports only rows exceeding their limits", () => {
    const result = budgetCheck(
      "Startup",
      "ms",
      [
        { name: "Fast", value: 45, limit: 500 },
        { name: "Slow", value: 600, limit: 500 },
      ],
      (v) => `${v} ms`,
    );
    expect(result.report).toBe(
      [
        "| Startup | Measured | Budget |",
        "| --- | --- | --- |",
        "| Fast | 45 ms | 500 ms |",
        "| Slow | 600 ms | 500 ms |",
      ].join("\n"),
    );
    expect(result.problems).toEqual(["Slow is 600 ms, over its budget of 500 in perf-budgets.json"]);
  });
});

describe("initialPaintAssets", () => {
  it("extracts deduplicated module scripts and modulepreload links while ignoring styles and other links", () => {
    const html = `<!doctype html>
<html>
  <head>
    <script type="module" crossorigin src="/assets/index-1.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/react-2.js">
    <link crossorigin href="/assets/vendor-3.js" rel="modulepreload">
    <link rel="modulepreload" crossorigin href="/assets/react-2.js">
    <link rel="stylesheet" crossorigin href="/assets/index-1.css">
    <link rel="icon" href="/favicon.ico">
  </head>
</html>`;
    expect(initialPaintAssets(html)).toEqual(["assets/index-1.js", "assets/react-2.js", "assets/vendor-3.js"]);
  });
});
