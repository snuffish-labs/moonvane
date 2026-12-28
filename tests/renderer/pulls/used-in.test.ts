import type { DiffLine, FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { declaredIn, isTest, usedIn, usesOf } from "../../../src/renderer/pulls/used-in.js";

const file = (path: string, lines: DiffLine[]): FileDiff => ({
  path,
  status: "modified",
  binary: false,
  added: 0,
  removed: 0,
  blob: null,
  hunks: [{ oldStart: 1, oldLines: 0, newStart: 1, newLines: 0, section: "", lines }],
});
const add = (text: string, line: number): DiffLine => ({ kind: "add", text, new: line });

describe("declaredIn", () => {
  it("finds the names declared on added lines, each once, and not on removed or context lines", () => {
    const backfill = file("Cli/Backfill.cs", [
      add("public sealed class SensitiveAuditBackfill", 3),
      add("export const limitOption = Limit();", 4),
      add("  var id = 1;", 5),
      // A local variable and a comment's words declare nothing another file could use.
      add("    var result = Load();", 6),
      add("  // let them retry, class Prose", 7),
      add("  retry(); // type Inline", 8),
      // Names every module has, and a string's words, say nothing either.
      add("    fn new() -> Self", 9),
      add("    def __init__(self):", 10),
      add('  log("record created");', 11),
      { kind: "del", text: "class OldName", old: 9 },
      { kind: "context", text: "class Kept", old: 10, new: 10 },
      add("class SensitiveAuditBackfill", 12),
    ]);
    expect(declaredIn(backfill)).toEqual(["SensitiveAuditBackfill", "limitOption"]);
  });
});

describe("usedIn", () => {
  /** Each name with where it is used, as `path:line`. */
  const usesIn = (of: FileDiff, ...others: FileDiff[]) =>
    usedIn(of, [of, ...others]).map(({ name, uses }) => [name, ...uses.map((u) => `${u.path}:${u.line}`)]);

  it("lists other files' added lines by the name they use, the most used first, whole words only", () => {
    const declaring = file("Cli/Backfill.cs", [
      add("class SensitiveAuditBackfill", 3),
      add("function retryOnce()", 8),
      add("record Unused();", 9),
    ]);
    const program = file("Program.cs", [
      add("app.Add<SensitiveAuditBackfill>();", 41),
      add("var x = SensitiveAuditBackfillOptions.Default;", 42),
      { kind: "context", text: "retryOnce();", old: 50, new: 50 },
    ]);
    const scheduler = file("Jobs/Scheduler.cs", [add("  retryOnce();", 118), add("  retryOnce();", 120)]);
    expect(usesIn(declaring, program, scheduler)).toEqual([
      ["retryOnce", "Jobs/Scheduler.cs:118", "Jobs/Scheduler.cs:120"],
      ["SensitiveAuditBackfill", "Program.cs:41"],
      ["Unused"],
    ]);
  });

  it("lists a line under every name it uses, once each", () => {
    const declaring = file("Orders/Order.cs", [add("record Order(Status Status);", 3), add("enum Status { New }", 5)]);
    const worker = file("Worker.cs", [add("Order next = new Order(Status.New);", 12)]);
    expect(usesIn(declaring, worker)).toEqual([
      ["Order", "Worker.cs:12"],
      ["Status", "Worker.cs:12"],
    ]);
  });

  it("says that nothing uses a script's name only when the file exports it", () => {
    const declaring = file("src/cart.ts", [
      add("export function total() {}", 1),
      add("function round() {}", 2),
      add("const RATE = 2;", 3),
      add("export const MAX = 9 * RATE;", 4),
      add("const LEAST = 1;", 5),
      add("export { LEAST };", 6),
    ]);
    expect(usesIn(declaring, file("src/page.ts", [add("total();", 7)]))).toEqual([
      ["total", "src/page.ts:7"],
      ["MAX"],
      ["LEAST"],
    ]);
  });

  it("looks only in files whose language shares names with this one", () => {
    const declaring = file("Orders/Status.cs", [add("public enum Status { New }", 3)]);
    const others = ["status.tsx", "README.md", "status.py"].map((path) => file(path, [add("Status", 1)]));
    const razor = file("Pages/Order.razor", [add("<p>@Status.New</p>", 8)]);
    expect(usesIn(declaring, ...others, razor)).toEqual([["Status", "Pages/Order.razor:8"]]);
  });

  it.each([
    ["src/cart.ts", "src/Cart.vue"],
    ["src/OrderService.java", "src/Checkout.kt"],
    ["src/Order.cs", "src/Order.xaml"],
    ["src/A.VB", "src/b.vb"],
    ["bin/lib", "bin/release"],
  ])("finds what %s declares in %s", (from, to) => {
    expect(usesIn(file(from, [add("class Order", 1)]), file(to, [add("Order next", 4)]))).toEqual([
      ["Order", `${to}:4`],
    ]);
  });

  it("finds nothing for a file that declares nothing", () => {
    const docs = file("docs/payments.md", [add("Retries wait a minute.", 1)]);
    expect(usesIn(docs, file("a.md", [add("Retries", 1)]))).toEqual([]);
  });
});

describe("isTest", () => {
  it.each([
    "tests/payments/retry.ts",
    "src/cart.test.ts",
    "src/cart_test.go",
    "tools/test_cart.py",
    "src/Shop.Tests/Cart.cs",
    "src/ShopTests/Cart.cs",
    "src/CartTests.cs",
    "src/CartSpec.kt",
    "integration-tests/cart.ts",
    "unit_tests/cart.py",
    "src/cart.cy.ts",
  ])("knows %s as a test", (path) => expect(isTest(path)).toBe(true));

  it.each([
    "src/latest/cart.ts",
    "src/contest.ts",
    "src/Latest.cs",
    "src/OpenApiSpec.cs",
    "src/TestimonialList.tsx",
    "src/inspect.ts",
  ])("knows %s as no test", (path) => expect(isTest(path)).toBe(false));
});

describe("usesOf", () => {
  const linesOf = (name: string, path: string, ...texts: string[]) =>
    usesOf(name, path, [
      file(
        path,
        texts.map((text, i) => add(text, i + 1)),
      ),
    ]).map((u) => u.line);

  it("lists every added line that uses the name, in its own file too, whole words only", () => {
    const sum = file("src/sum.ts", [
      add("export function sum(rows) {", 1),
      add("  return rows.length ? sum(rows.slice(1)) : 0;", 2),
      { kind: "context", text: "sum(old);", old: 3, new: 3 },
      { kind: "del", text: "sum(gone);", old: 4 },
    ]);
    const other = file("src/other.js", [
      add("const summary = checksum(1);", 1),
      add("// sum it up", 2),
      add('log("the sum"); // the sum', 3),
      add("const $sum = sum$(1);", 4),
      add("sum(1);", 5),
    ]);
    // Prose and other languages can't use a TypeScript name.
    const others = ["README.md", "sum.py"].map((path) => file(path, [add("They sum up", 1)]));
    expect(usesOf("sum", "src/sum.ts", [sum, other, ...others]).map((u) => `${u.path}:${u.line}`)).toEqual([
      "src/sum.ts:1",
      "src/sum.ts:2",
      "src/other.js:5",
    ]);
    expect(usesOf("$sum", "src/sum.ts", [other])).toEqual([
      { path: "src/other.js", line: 4, text: "const $sum = sum$(1);" },
    ]);
  });

  it("reads the code a template holds, and not its words", () => {
    const uses = linesOf(
      "sum",
      "a.ts",
      "log(`total ${sum(items)}`)",
      "log(`total ${pick({ by: 1 }, sum(items))}`)",
      "log(`a ${f(`b`, sum(x))} c`)",
      "log(`the sum {sum}`)",
      'log("total {sum(items)}")',
      'log(`total ${label("sum")}`)',
      "it's sum(1)",
    );
    expect(uses).toEqual([1, 2, 3, 7]);
  });

  it("reads the code in Python's and C#'s interpolated strings", () => {
    const python = [
      "print(f'total {sum(items)}')",
      'print(f"{sum(x):{width}}")',
      'print(f"""{sum(x)}""")',
      'print(f"total {{sum}}")',
      'print("{sum(x)}")',
    ];
    expect(linesOf("sum", "a.py", ...python)).toEqual([1, 2, 3]);
    const csharp = [
      'Log($"total {Sum(items):N2} of Sum");',
      'Log($"{Sum(d["a"])}");',
      'Log($@"{Sum(x)}");',
      'Log($"""{Sum(x)}""");',
      'Log($"{{Sum}}");',
    ];
    expect(linesOf("Sum", "a.cs", ...csharp)).toEqual([1, 2, 3, 4]);
  });

  it("knows a comment from a private field by the language", () => {
    expect(linesOf("sum", "a.ts", "  #total = sum(rows);", "x = 1; // then sum it")).toEqual([1]);
    expect(linesOf("sum", "a.py", "# sum it", "x = 1  # then sum it", "x = 7 // sum(y)", 'x = "#" + sum(y)')).toEqual([
      3, 4,
    ]);
    expect(linesOf("Sum", "a.cs", "#region Sum")).toEqual([]);
  });

  it("reads a line of quotes that never close at once", () => {
    const start = performance.now();
    expect(linesOf("sum", "a.py", `${"f'{f\"{".repeat(160)} sum`)).toEqual([1]);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
