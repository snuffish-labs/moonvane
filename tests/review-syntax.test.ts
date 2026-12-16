import { describe, expect, it } from "vitest";
import { familyOf, type Token, tokenize } from "../src/renderer/review/syntax.js";

const roles = (tokens: Token[]) => tokens.filter((t) => t.role).map((t) => `${t.role}:${t.text}`);

describe("syntax colours", () => {
  it("colours a TSX line: keywords, components, tags, attributes, strings and numbers", () => {
    const line = 'return <Spark size={12} aria-label="ok" /><span className="x">';
    expect(roles(tokenize(line, "c"))).toEqual([
      "keyword:return",
      "punct:<",
      "component:Spark",
      "attr:size",
      "punct:={",
      "number:12",
      "punct:}",
      "attr:aria-label",
      "punct:=",
      'string:"ok"',
      "punct:/>",
      "punct:<",
      "tag:span",
      "attr:className",
      "punct:=",
      'string:"x"',
      "punct:>",
    ]);
  });

  it("keeps the line's text whole, spaces included", () => {
    const line = '  const a = "b"; // why  ';
    expect(
      tokenize(line, "c")
        .map((t) => t.text)
        .join(""),
    ).toBe(line);
  });

  it("does not take an assignment outside a tag for an attribute, and colours comments", () => {
    expect(roles(tokenize("let count = 1; // one", "c"))).toEqual([
      "keyword:let",
      "punct:=",
      "number:1",
      "punct:;",
      "comment:// one",
    ]);
  });

  it("reads # comments in Python and shell, and leaves Markdown plain", () => {
    expect(roles(tokenize("def a(): return 'x'  # note", "hash"))).toEqual([
      "keyword:def",
      "punct:():",
      "keyword:return",
      "string:'x'",
      "comment:# note",
    ]);
    expect(familyOf("docs/README.md")).toBeNull();
    expect(familyOf("src/App.TSX")).toBe("c");
    expect(tokenize("# Title", familyOf("a.md"))).toEqual([{ text: "# Title" }]);
  });
});
