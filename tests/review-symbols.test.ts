import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { symbolsOf } from "../src/renderer/review/symbols.js";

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

  it("has none for a file with no grammar", async () => {
    expect(await named("notes.txt", "class A {}")).toEqual([]);
  });
});
