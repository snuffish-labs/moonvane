import { describe, expect, it } from "vitest";
import { definitionsOf } from "../../../src/renderer/review/definition.js";

const file = (path: string, at: number[], text: string) => ({ path, at, lines: text.split("\n") });
const picked = async (name: string, ...files: ReturnType<typeof file>[]) =>
  (await definitionsOf({ name, marked: true }, files)).map((d) => `${d.path}:${d.line}`);

describe("picking a name's declaration among the lines main found (RX18)", () => {
  it("picks C#'s methods and types by the grammar, not calls or parameters", async () => {
    const worker = file(
      "Worker.cs",
      [1, 3, 5],
      "public class Worker : IRetry\n{\n    public async Task RunAsync(int id)\n    {\n        items.ForEach(x =>\n            RunAsync(x));\n    }\n}",
    );
    const other = file("Host.cs", [3], "class Host\n{\n    void Start(Worker RunAsync) => RunAsync.Go();\n}");
    expect(await picked("RunAsync", worker, other)).toEqual(["Worker.cs:3"]);
    expect(await picked("Worker", { ...worker, at: [1] }, other)).toEqual(["Worker.cs:1"]);
  });

  it("picks TypeScript's functions, methods and types, not a call over several lines", async () => {
    const use = file("use.ts", [2], "function use() {\n  retry(a,\n    b);\n}");
    const both = file(
      "retry.ts",
      [1, 4],
      "export const retry = (f) => f();\n\nclass Queue {\n  retry(f: Job): void {\n  }\n}",
    );
    expect(await picked("retry", use, both)).toEqual(["retry.ts:1", "retry.ts:4"]);
    expect(await picked("Job", use, file("job.ts", [1], "export type Job = () => void;"))).toEqual(["job.ts:1"]);
  });

  it("lists a constant or a property beside a method of its name, since no grammar marks those", async () => {
    const files = [
      file("options.ts", [1], "export const options = {};"),
      file("Form.ts", [2], "class Form {\n  options(): void {\n  }\n}"),
      file("use.ts", [2], "function use() {\n  options(a,\n    b);\n}"),
    ];
    const of = async (marked: boolean) => (await definitionsOf({ name: "options", marked }, files)).map((d) => d.path);
    expect(await of(false)).toEqual(["options.ts", "Form.ts"]);
    expect(await of(true)).toEqual(["Form.ts"]);
    const name = file("Order.cs", [3], "class Order\n{\n    public string Total { get; set; }\n}");
    const total = file("Cart.cs", [3], "class Cart\n{\n    public int Total()\n    {\n    }\n}");
    expect((await definitionsOf({ name: "Total", marked: false }, [name, total])).map((d) => d.path)).toEqual([
      "Order.cs",
      "Cart.cs",
    ]);
  });

  it("finds nothing when every line is a call, as for a package's function", async () => {
    const test = file("pay.test.ts", [2], 'it("pays", () => {\n  expect(screen.getByRole("button", {\n  }));\n});');
    expect(await picked("expect", test)).toEqual([]);
    // Go's grammar gives a call and a declaration the same scope, so there main's pick stands.
    expect(await picked("Total", file("pay.go", [1], "func Total(a int) int {\n}"))).toEqual(["pay.go:1"]);
  });

  it("keeps every line when the grammar marks none, or there is no grammar", async () => {
    expect(await picked("LIMIT", file("a.ts", [1], "export const LIMIT = 3;"))).toEqual(["a.ts:1"]);
    expect(await picked("Go", file("a.xyz", [1, 2], "function Go()\nfunction Go()"))).toEqual(["a.xyz:1", "a.xyz:2"]);
  });
});
