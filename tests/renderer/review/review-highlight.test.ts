import type { FileDiff } from "@moonvane/core";
import { describe, expect, it, vi } from "vitest";
import { colourLines, languageOf, oldFileOf, type Token } from "../../../src/renderer/review/highlight.js";

const roles = (tokens: Token[]) => tokens.filter((t) => t.role).map((t) => `${t.role}:${t.text.trim()}`);

describe("syntax colours", () => {
  it("picks the grammar from the file name, and none for a file it doesn't know", () => {
    expect(languageOf("src/Auth/Cooldown.cs")).toBe("csharp");
    expect(languageOf("Views/Login.cshtml")).toBe("razor");
    expect(languageOf("deploy/Dockerfile")).toBe("docker");
    expect(languageOf("scripts/setup.ps1")).toBe("powershell");
    expect(languageOf("src/main.rs")).toBe("rust");
    expect(languageOf("cmd/main.go")).toBe("go");
    expect(languageOf("notes.txt")).toBeNull();
    expect(languageOf("Makefile")).toBeNull();
  });

  it("colours C#: keywords, types, numbers and comments", async () => {
    const [line] = await colourLines("static readonly TimeSpan Wait = TimeSpan.FromSeconds(60); // a minute", "csharp");
    const r = roles(line ?? []);
    expect(r).toContain("keyword:static");
    expect(r).toContain("keyword:readonly");
    expect(r).toContain("number:60");
    expect(r).toContain("comment:// a minute");
  });

  it("gives each of the thirteen roles to a token of TypeScript, and none to a variable", async () => {
    const lines = await colourLines(
      `/** Picks a {@link Crate}. */
@Injectable()
export class Harvest extends Base {
  pick(crate: Crate, most = 40) {
    const ripe = crate.fruit >= most;
    return { ripe, by: "hand" }; // no machine
  }
}`,
      "typescript",
    );
    const markup = await colourLines('<div className="row" />;', "tsx");
    const r = [...lines, ...markup].flatMap(roles);
    expect(r).toEqual(
      expect.arrayContaining([
        ...["comment:/**", "doc:Picks a", "tag:link", "type:Crate", "type:Base", "function:Injectable"],
        ...["keyword:extends", "function:pick", "parameter:crate", "parameter:most", "operator:=", "number:40"],
        ...["property:fruit", "operator:>=", "property:by", 'string:"hand"', "comment:// no machine"],
        ...["tag:div", "attr:className", "punct:{"],
      ]),
    );
    const plain = lines.flat().filter((t) => !t.role);
    expect(plain.map((t) => t.text.trim()).filter(Boolean)).toEqual(["ripe", "crate", "most", "ripe"]);
  });

  it("gives them to C#'s, with a doc comment's tags and brackets apart from its words", async () => {
    const lines = await colourLines(
      `/// <param name="most">The most crates.</param>
[Obsolete("Use Pick")]
public FruitKind Pick(Crate crate, int most)
{
    _log.Write(crate.Kind); // no machine
    return most >= 40 ? FruitKind.Plum : _last;
}`,
      "csharp",
    );
    expect(roles((lines[0] ?? []).filter((t) => t.text.trim()))).toEqual([
      ...["comment:///", "punct:<", "tag:param", "attr:name", "punct:=", 'string:"most"', "punct:>"],
      ...["doc:The most crates.", "punct:</", "tag:param", "punct:>"],
    ]);
    const r = lines.flatMap(roles);
    expect(r).toEqual(
      expect.arrayContaining([
        ...["type:Obsolete", "keyword:public", "type:FruitKind", "function:Pick", "parameter:crate"],
        ...["function:Write", "property:Kind", "comment:// no machine", "operator:>=", "number:40", "property:Plum"],
      ]),
    );
    const plain = lines.flat().filter((t) => !t.role);
    expect(plain.map((t) => t.text.trim()).filter(Boolean)).toEqual(["_log", "crate", "most", "FruitKind", "_last"]);
  });

  it("colours a whole line however slow the machine is", async () => {
    // Each look at the clock is a second later, as on a CPU too busy to finish a line within Shiki's time limit.
    let now = 0;
    const clock = vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
    try {
      const [line] = await colourLines("const slowMachine = Math.max(60, 61); // a minute", "javascript");
      const r = roles(line ?? []);
      expect(r).toContain("number:61");
      expect(r.at(-1)).toBe("comment:// a minute");
    } finally {
      clock.mockRestore();
    }
  });

  it("leaves a line too long to colour plain, and colours the lines after it", async () => {
    const minified = `var a=[${"1,".repeat(10_000)}];`;
    const [long, next] = await colourLines(`${minified}\nreturn 42;`, "javascript");
    expect(long?.map((t) => [t.text.length, t.role])).toEqual([[minified.length, undefined]]);
    expect(roles(next ?? [])).toContain("number:42");
  });

  it("keeps a block comment coloured on every line, and a keyword inside it plain words of the comment", async () => {
    const lines = await colourLines(
      "/* A failed send lifts the wait,\n   so the user can try again. */\nreturn x;",
      "csharp",
    );
    expect(lines[1]?.every((t) => t.role === "comment" || t.text.trim() === "")).toBe(true);
    expect(roles(lines[2] ?? [])).toContain("keyword:return");
  });

  it("keeps each line's text whole, spaces included", async () => {
    const code = "  const a = 'x';\n\tif (a) { return; }";
    const lines = await colourLines(code, "typescript");
    expect(lines.map((l) => l.map((t) => t.text).join(""))).toEqual(code.split("\n"));
  });

  it("colours multi-line TypeScript template strings accurately across lines", async () => {
    const lines = await colourLines("const msg = `hello\n  world`;\nconst n = 42;", "typescript");
    expect(roles(lines[0] ?? [])).toContain("keyword:const");
    expect(roles(lines[1] ?? [])).toContain("string:world`");
    expect(roles(lines[2] ?? [])).toContain("number:42");
  });

  it("returns the cached token array on repeated calls for the same code and language", async () => {
    const code = "const cachedCheck = 123;";
    const first = await colourLines(code, "typescript");
    const second = await colourLines(code, "typescript");
    expect(second).toBe(first);
    const otherLang = await colourLines(code, "javascript");
    expect(otherLang).not.toBe(first);
  });

  it("rebuilds the old file from the file now and the hunks", () => {
    const old = ["a", "b", "c", "d", "e", "f", "g"];
    const now = ["a", "B", "c", "d", "e", "f", "g", "h"];
    const file: FileDiff = {
      path: "x.ts",
      status: "modified",
      binary: false,
      added: 2,
      removed: 1,
      blob: "b",
      hunks: [
        {
          oldStart: 1,
          oldLines: 3,
          newStart: 1,
          newLines: 3,
          section: "",
          lines: [
            { kind: "context", text: "a", old: 1, new: 1 },
            { kind: "del", text: "b", old: 2 },
            { kind: "add", text: "B", new: 2 },
            { kind: "context", text: "c", old: 3, new: 3 },
          ],
        },
        {
          oldStart: 6,
          oldLines: 2,
          newStart: 6,
          newLines: 3,
          section: "",
          lines: [
            { kind: "context", text: "f", old: 6, new: 6 },
            { kind: "context", text: "g", old: 7, new: 7 },
            { kind: "add", text: "h", new: 8 },
          ],
        },
      ],
    };
    expect(oldFileOf(now, file)).toEqual(old);
  });
});
