import type { DiffLine, FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { declaredIn, usedIn } from "../src/renderer/pulls/used-in.js";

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
  it("lists other files' added lines that use one of the names, by their new line, whole words only", () => {
    const declaring = file("Cli/Backfill.cs", [add("class SensitiveAuditBackfill", 3), add("function retryOnce()", 8)]);
    const program = file("Program.cs", [
      add("app.Add<SensitiveAuditBackfill>();", 41),
      add("var x = SensitiveAuditBackfillOptions.Default;", 42),
      { kind: "context", text: "retryOnce();", old: 50, new: 50 },
    ]);
    const scheduler = file("Jobs/Scheduler.cs", [add("  retryOnce();", 118)]);
    expect(usedIn(declaring, [declaring, program, scheduler])).toEqual([
      { name: "SensitiveAuditBackfill", path: "Program.cs", line: 41 },
      { name: "retryOnce", path: "Jobs/Scheduler.cs", line: 118 },
    ]);
  });

  it("finds nothing for a file that declares nothing", () => {
    const docs = file("docs/payments.md", [add("Retries wait a minute.", 1)]);
    expect(usedIn(docs, [docs, file("a.ts", [add("Retries", 1)])])).toEqual([]);
  });
});
