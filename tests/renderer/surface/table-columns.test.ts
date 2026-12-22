import { describe, expect, it } from "vitest";
import { areMoves, kindOfColumn, splitPath } from "../../../src/renderer/surface/table-columns.js";

describe("a table's columns", () => {
  it.each([
    ["path", ["src/main.ts", "vite.config.ts", "docs/", "./a.md"]],
    ["path", ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "none yet"]],
    ["number", ["12", "-3.5", "1,290 ms", "92%", "1480", "$40"]],
    ["number", ["1", "2", "", "", "4 kB"]],
    ["number", ["12 KB", "340 KB", "1.2 TB"]],
    ["text", ["12/01/2026", "2026/12/22"]],
    ["status", ["passed", "Failed", "running"]],
    ["text", ["passed", "rebased", "running"]],
    ["text", ["1.2.3", "2026-12-22", "#12"]],
    ["text", ["N/A", "and/or", "Node.js", "https://example.com/a.ts"]],
    ["text", ["", ""]],
    ["text", []],
  ] as const)("reads a %s column from %j", (kind, values) => {
    expect(kindOfColumn(values)).toBe(kind);
  });

  it("cuts a path before its last name, also a folder's", () => {
    expect(splitPath("src/main/quit.ts")).toEqual({ folder: "src/main/", name: "quit.ts" });
    expect(splitPath("src/main/")).toEqual({ folder: "src/", name: "main/" });
    expect(splitPath("quit.ts")).toEqual({ folder: "", name: "quit.ts" });
  });

  it("takes two columns as moves only when every row keeps its name", () => {
    expect(areMoves(["src/a.ts", "b.ts"], ["src/main/a.ts", "src/b.ts"])).toBe(true);
    expect(areMoves(["src/a.ts", "src/b.ts"], ["src/main/a.ts", "src/c.ts"])).toBe(false);
    expect(areMoves(["src/a.ts", ""], ["src/main/a.ts", ""])).toBe(false);
  });
});
