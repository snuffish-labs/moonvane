import type { MessagePart } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { blocksOf, isCut } from "../../../src/renderer/chat/step-detail.js";
import type { ToolStatus } from "../../../src/renderer/chat/turn.js";

type ToolCall = Extract<MessagePart, { type: "tool-call" }>;
const call = (name: string, input: Record<string, unknown>): ToolCall => ({
  ...{ type: "tool-call", id: "c", name, arguments: JSON.stringify(input), input },
  state: "input-complete",
});
const blocks = (name: string, input: Record<string, unknown>, output = "", status: ToolStatus = "done") =>
  blocksOf(call(name, input), status, output);
const code = (lang: string, text: string) => ({ kind: "code", lang, text });
const note = (text: string) => ({ kind: "note", text });

describe("what a step shows", () => {
  it("is an edit's lines as a diff, each edit of several in a block of its own", () => {
    const [before, after] = ["a\nb\nc", "a\nB\nc\nd"];
    const diff = code("diff", " a\n-b\n+B\n c\n+d");
    expect(blocks("Edit", { file_path: "/w/a.ts", old_string: before, new_string: after }, "updated")).toEqual([diff]);
    const edits = [
      { old_string: before, new_string: after },
      { old_string: "x", new_string: "" },
    ];
    expect(blocks("MultiEdit", { file_path: "/w/a.ts", edits })).toEqual([diff, code("diff", "-x")]);
  });

  it("says why an edit failed under what it would have changed", () => {
    const edit = { file_path: "/w/a.ts", old_string: "a", new_string: "b" };
    expect(blocks("Edit", edit, "String not found", "error")).toEqual([
      code("diff", "-a\n+b"),
      code("output", "String not found"),
    ]);
  });

  it("is what was written to a file, in the file's language", () => {
    expect(blocks("Write", { file_path: "/w/a.ts", content: "const a = 1;" }, "File created")).toEqual([
      code("ts", "const a = 1;"),
    ]);
  });

  it("is what Claude Code said of a change with nothing to draw", () => {
    expect(blocks("Write", { file_path: "/w/__init__.py", content: "" }, "File created")).toEqual([
      code("output", "File created"),
    ]);
  });

  it("is what a command printed, under the command where the title can't hold it", () => {
    expect(blocks("Bash", { command: "npm test", description: "Test" }, "3 passed")).toEqual([
      code("output", "3 passed"),
    ]);
    for (const long of ["cd a\nnpm test", `echo ${"x".repeat(200)}`])
      expect(blocks("Bash", { command: long }, "ok")).toEqual([code("bash", long), code("output", "ok")]);
  });

  it("is what else a tool was given, and what it gave back", () => {
    expect(blocks("Read", { file_path: "/w/a.ts" }, "1 a")).toEqual([code("output", "1 a")]);
    expect(blocks("Grep", { pattern: "vat", path: "src" }, "src/a.ts")).toEqual([
      code("json", '{\n  "path": "src"\n}'),
      code("output", "src/a.ts"),
    ]);
    expect(blocks("mcp__shop__orders", { day: 1 }, "none")).toEqual([
      code("json", '{\n  "day": 1\n}'),
      code("output", "none"),
    ]);
  });

  it("is a screen's own text, not the call around it", () => {
    expect(blocks("mcp__kladler_ui__surface_open", { dsl: "surface a\n  text hi" }, "opened")).toEqual([
      code("dsl", "surface a\n  text hi"),
      code("output", "opened"),
    ]);
  });

  it("is what a subagent was asked and what it came back with, to read", () => {
    expect(blocks("Agent", { description: "Look", prompt: "Look **hard**" }, "# Found")).toEqual([
      { kind: "prose", name: "Asked", text: "Look **hard**" },
      { kind: "prose", name: "Came back with", text: "# Found" },
    ]);
  });

  it("says so where nothing came back", () => {
    const said = (status: ToolStatus, output = "") => blocks("Bash", { command: "ls" }, output, status);
    expect(said("done")).toEqual([note("It gave nothing back.")]);
    expect(said("running")).toEqual([note("It still runs.")]);
    expect(said("idle", '{"status":"interrupted"}')).toEqual([note("It was stopped before it gave anything back.")]);
    expect(said("unfinished")).toEqual([note("The turn ended before it gave anything back.")]);
  });
});

it("knows an output whose middle a session left out", () => {
  expect(isCut(`${"a".repeat(200)}\n…\n${"b".repeat(1800)}`)).toBe(true);
  expect(isCut("one\n…\ntwo")).toBe(false);
});
