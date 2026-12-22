import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { symbolsOf } from "../../../src/renderer/review/symbols.js";

/** An added file of `text`: every line is an added one. */
const added = (path: string, text: string): FileDiff => {
  const lines = text.split("\n").map((t, i) => ({ kind: "add" as const, new: i + 1, text: t }));
  return {
    path,
    status: "added",
    binary: false,
    added: lines.length,
    removed: 0,
    blob: "b",
    hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, section: "", lines }],
  };
};
const named = async (path: string, text: string) =>
  (await symbolsOf(added(path, text), null)).map((s) => `${s.line} ${s.kind} ${s.name}`);

describe("the symbols a diff adds or changes", () => {
  it("finds TypeScript's classes, types and functions, not what they use or call", async () => {
    const text = [
      "export type Id = Order;",
      "interface Job extends Base { run(id: Id): void }",
      "enum State { on }",
      "export const retry = async (job: Job) => send(job);",
      "export class Worker extends Base {",
      "  private stop(): void {",
      "    this.halt(new Error());",
      "  }",
      "}",
    ].join("\n");
    expect(await named("a.ts", text)).toEqual([
      "1 type Id",
      "2 interface Job",
      "2 function run",
      "3 enum State",
      "4 function retry",
      "5 class Worker",
      "6 function stop",
    ]);
  });

  it("finds C#'s, and leaves out calls, which its grammar scopes as methods", async () => {
    const text = [
      "namespace Shop.Payments;",
      "public sealed record Order(int Id);",
      "public interface IWorker { Task Run(int id); }",
      "public class Worker : IWorker",
      "{",
      "    public Worker(int tries) { }",
      "    public async Task<int> Run(int id)",
      "    {",
      "        Call(id);",
      "        await Send(id);",
      "        if (Ready(id)) return Next(id);",
      "        items.Select(x => Map(x));",
      "        var n = Count(id);",
      "        if (ready) Send(id);",
      "        var m = ready ? Send(id) : Skip(id);",
      "        var more = n > Count(id);",
      "    }",
      "    private List<int>? Left() => null;",
      "    void IDisposable.Dispose() { }",
      "    Task<int> IJob<int>.Next() { return Queue.Take(1); }",
      "}",
    ].join("\n");
    expect(await named("A.cs", text)).toEqual([
      "2 record Order",
      "3 interface IWorker",
      "3 function Run",
      "4 class Worker",
      "6 function Worker",
      "7 function Run",
      "18 function Left",
      "19 function Dispose",
      "20 function Next",
    ]);
  });

  it("finds the C# declared in Razor's code blocks, not what the markup or the code calls", async () => {
    const text = [
      '<button @onclick="() => Run(1)">@Label(2)</button>',
      "@code {",
      "    public class Row { }",
      "    private async Task Run(int id)",
      "    {",
      "        await Send(id);",
      "        Stop(id);",
      "    }",
      "    private int Left() => Count(1);",
      "}",
      "<script>",
      "class Cart {",
      "  refresh() { load(1); }",
      "}",
      "</script>",
    ].join("\n");
    expect(await named("Orders.razor", text)).toEqual([
      "3 class Row",
      "4 function Run",
      "9 function Left",
      "12 class Cart",
      "13 function refresh",
    ]);
  });

  it("finds what SQL creates or alters, by its own name, not what it runs", async () => {
    const text = [
      "CREATE TABLE dbo.Orders (Id INT);",
      "create or alter procedure [dbo].[Save Order] @id INT AS",
      "  EXEC dbo.Other @id;",
      "  SELECT COUNT(*) FROM Orders;",
      "ALTER PROC dbo.Retry AS",
      "CREATE FUNCTION fnLeft() RETURNS INT",
      "CREATE VIEW IF NOT EXISTS late AS SELECT 1",
      "CREATE UNIQUE INDEX IX_Orders ON Orders(Id)",
      "/*",
      "CREATE TABLE Gone (Id INT)",
      "*/",
      "-- CREATE TABLE Never (Id INT)",
      "ALTER TABLE IF EXISTS ONLY Användare ADD x INT",
      "CREATE TABLE `shop`.`carts` (id INT)",
      "CREATE MATERIALIZED VIEW totals AS SELECT 1",
    ].join("\n");
    expect(await named("orders.sql", text)).toEqual([
      "1 table Orders",
      "2 procedure Save Order",
      "5 procedure Retry",
      "6 function fnLeft",
      "7 view late",
      "13 table Användare",
      "14 table carts",
      "15 view totals",
    ]);
    // An altered one was there before, though no removed line says so.
    const states = (await symbolsOf(added("orders.sql", text), null)).map((s) => s.state);
    expect(states).toEqual(["new", "new", "changed", "new", "new", "changed", "new", "new"]);
  });

  it("finds PowerShell's functions, classes and methods, not what they call", async () => {
    const text = [
      "function Get-Order {",
      "  param([int]$Id)",
      "  Send-Order $Id",
      "  [int]$n = [Math]::Max(1, 2)",
      "}",
      "function script:Skip-Order($Id) { }",
      "filter Where-Late { $_ }",
      "class Order {",
      "  [int]$Id",
      "  hidden [string[]] Lines([int]$from) { $this.Stop() }",
      "}",
      "enum State { On }",
      "<#",
      "function Gone { }",
      "#>",
      "function Hämta-Order {",
      "  if (Test-Path $x) { Stop-Order }",
      "  foreach ($o in $orders) { Send-Order $o }",
      "}",
      "class Cart {",
      "  Cart([int]$id) { }",
      "  Run() {",
      "  [Dictionary[string, int]] Counts() {",
    ].join("\n");
    expect(await named("orders.ps1", text)).toEqual([
      "1 function Get-Order",
      "6 function Skip-Order",
      "7 function Where-Late",
      "8 class Order",
      "10 function Lines",
      "12 enum State",
      "16 function Hämta-Order",
      "20 class Cart",
      "21 function Cart",
      "22 function Run",
      "23 function Counts",
    ]);
  });

  it("has none for a file with no grammar", async () => {
    expect(await named("notes.txt", "class A {}")).toEqual([]);
  });
});
