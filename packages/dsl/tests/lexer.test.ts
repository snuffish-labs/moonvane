import { describe, expect, it } from "vitest";
import { tokenize } from "../src/index.js";

describe("tokenize", () => {
  it("tokenizes strings, escapes, numbers, comments, vars, refs, pointers, arrows, and CSS tokens", () => {
    const src = `
      // line comment
      # hash comment
      tokens { --accent "#89b4fa" }
      data /step/0 = -42.5
      edit @b.top.title "Old\\n\\"Line\\"" -> "New\\tLine"
      text value=$data.count
    `;
    const res = tokenize(src);
    expect(res.diagnostics).toEqual([]);
    expect(res.incomplete).toBe(false);

    const pairs = res.tokens.filter((t) => t.kind !== "newline" && t.kind !== "eof").map((t) => [t.kind, t.value]);

    expect(pairs).toEqual([
      ["ident", "tokens"],
      ["lbrace", "{"],
      ["ident", "--accent"],
      ["string", "#89b4fa"],
      ["rbrace", "}"],
      ["ident", "data"],
      ["pointer", "/step/0"],
      ["equals", "="],
      ["number", "-42.5"],
      ["ident", "edit"],
      ["ref", "@b.top.title"],
      ["string", 'Old\n"Line"'],
      ["arrow", "->"],
      ["string", "New\tLine"],
      ["ident", "text"],
      ["ident", "value"],
      ["equals", "="],
      ["var", "$data.count"],
    ]);
  });

  it("reads an each item index into a ref, and still closes a list of refs", () => {
    const res = tokenize("comment @snippet[0][2]:4-6\nfocus=[@a, @b]");
    expect(res.diagnostics).toEqual([]);
    const pairs = res.tokens.filter((t) => t.kind !== "newline" && t.kind !== "eof").map((t) => [t.kind, t.value]);
    expect(pairs).toEqual([
      ["ident", "comment"],
      ["ref", "@snippet[0][2]:4-6"],
      ["ident", "focus"],
      ["equals", "="],
      ["lbracket", "["],
      ["ref", "@a"],
      ["comma", ","],
      ["ref", "@b"],
      ["rbracket", "]"],
    ]);
  });

  it("supports triple-quoted multiline strings for code and diff snippets", () => {
    const src = 'code lang=ts """\nconst x = "hi";\nreturn x;\n"""';
    const res = tokenize(src);
    expect(res.diagnostics).toEqual([]);
    const str = res.tokens.find((t) => t.kind === "string");
    expect(str?.value).toBe('const x = "hi";\nreturn x;\n');
  });

  it("reports unterminated strings in strict mode but tolerates them while streaming", () => {
    const strict = tokenize('text "hello', false);
    expect(strict.incomplete).toBe(true);
    expect(strict.diagnostics.map((d) => d.code)).toEqual(["unterminated-string"]);

    const streaming = tokenize('text "hello', true);
    expect(streaming.incomplete).toBe(true);
    expect(streaming.diagnostics).toEqual([]);
    expect(streaming.tokens.find((t) => t.kind === "string")?.value).toBe("hello");
  });

  it("records diagnostics for unexpected characters without throwing", () => {
    const res = tokenize("text ~ `bad`");
    expect(res.diagnostics.length).toBeGreaterThanOrEqual(2);
    expect(res.diagnostics[0]?.code).toBe("unexpected-char");
  });
});
