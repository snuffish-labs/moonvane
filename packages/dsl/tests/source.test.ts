import { describe, expect, it } from "vitest";
import {
  parseAndValidateSurface,
  parseReply,
  type SurfaceReply,
  serializeReply,
  sourcesOf,
  splitPathLine,
} from "../src/index.js";

function surfaceOf(dsl: string) {
  const { surface, diagnostics } = parseAndValidateSurface(dsl);
  expect(diagnostics).toEqual([]);
  if (!surface) throw new Error("No surface");
  return surface;
}

const MOCKUP = surfaceOf(`surface "head" title="Head" {
  tokens { --density "1" }
  options mixable=true {
    option "a" title="A" {
      frame id="frame-a" source="src/Head.tsx:12" {
        part "top" { text id="title-a" "Head" editable=true }
        part "meta" source="src/Meta.tsx" { each in=$data.rows { text id="nav:row" $item } }
      }
    }
    option "b" title="B" {
      frame id="frame-b" { part "top" { text id="title-b" "Head" editable=true } }
    }
  }
}`);

const reply = (rest: Partial<SurfaceReply>): SurfaceReply => ({ surfaceId: "head", ...rest });

describe("splitPathLine", () => {
  it.each([
    ["src/a.ts", "src/a.ts", null],
    ["src/a.ts:12", "src/a.ts", 12],
    ["src/a.ts:12-20", "src/a.ts", 12],
    ["src/a.ts:12:5", "src/a.ts", 12],
    ["/Users/me/a b.ts:3", "/Users/me/a b.ts", 3],
    ["C:\\repo\\a.ts", "C:\\repo\\a.ts", null],
    ["src/a.ts:0", "src/a.ts:0", null],
  ])("reads %s", (text, path, line) => {
    expect(splitPathLine(text)).toEqual({ path, line });
  });
});

describe("the source prop", () => {
  const codes = (node: string) => parseAndValidateSurface(`surface "s" { ${node} }`).diagnostics.map((d) => d.code);

  it("takes a literal path on a frame and a part", () => {
    expect(codes('frame source="src/a.tsx:4" { part "top" source="src/b.tsx" { text "x" } }')).toEqual([]);
  });

  it("tells Claude when it's bound, blank or on another node", () => {
    expect(codes("frame source=$data.file { }")).toEqual(["invalid-source"]);
    expect(codes('part "top" source=" " { }')).toEqual(["invalid-source"]);
    expect(codes('card source="src/a.tsx" { }')).toEqual(["unknown-prop"]);
  });
});

describe("sourcesOf", () => {
  it("gives an edit and a comment the nearest source above, also inside each and on a code line", () => {
    const edits = [{ target: "title-a", before: "Head", after: "Top" }];
    const comments = [
      { target: "nav:row[1]", note: "Bolder" },
      { target: "nav:row[0]:4-6", note: "Shorter" },
      { target: "title-b", note: "No file" },
    ];
    expect(sourcesOf(MOCKUP, reply({ edits, comments }))).toEqual({
      "title-a": "src/Head.tsx:12",
      "nav:row[1]": "src/Meta.tsx",
      "nav:row[0]:4-6": "src/Meta.tsx",
    });
  });

  it("gives a pin its frame's source", () => {
    const pins = [{ target: "frame-a", x: 10, y: 10, note: "Tighter" }];
    expect(sourcesOf(MOCKUP, reply({ pins }))).toEqual({ "frame-a": "src/Head.tsx:12" });
  });

  it("names the mixed-in part's file, and the picked option's own part it goes into", () => {
    expect(sourcesOf(MOCKUP, reply({ mix: { top: "b", meta: "a" } }))).toEqual({ "frame-a.meta": "src/Meta.tsx" });
    expect(sourcesOf(MOCKUP, reply({ pick: ["a"], mix: { top: "b" } }))).toEqual({ "frame-a.top": "src/Head.tsx:12" });
  });

  it("names each frame that has a file for a token change, but none in an option passed over", () => {
    const tokens = { "--density": "0.9" };
    expect(sourcesOf(MOCKUP, reply({ tokens }))).toEqual({ "frame-a": "src/Head.tsx:12" });
    expect(sourcesOf(MOCKUP, reply({ pick: ["a"], tokens }))).toEqual({ "frame-a": "src/Head.tsx:12" });
    expect(sourcesOf(MOCKUP, reply({ pick: ["b"], tokens }))).toEqual({});
    expect(sourcesOf(MOCKUP, reply({ pick: ["a"] }))).toEqual({});
  });
});

describe("source lines in a reply", () => {
  it("round-trips them, quoting a target the lexer can't read after @", () => {
    const sent = reply({ sources: { "row[1]:4-6": 'src/"a".tsx:2', "a.b.c": "src/b.tsx", "save row": "src/c.tsx" } });
    const text = serializeReply(sent);
    expect(text).toContain('  source @row[1]:4-6 "src/\\"a\\".tsx:2"');
    expect(text).toContain('  source "save row" "src/c.tsx"');
    expect(parseReply(text)).toEqual({ reply: sent, diagnostics: [] });
  });

  it("reports one without a path", () => {
    const { reply: read, diagnostics } = parseReply('reply "s" {\n  source @a\n}');
    expect(diagnostics.map((d) => d.code)).toEqual(["invalid-reply-source"]);
    expect(read?.sources).toBeUndefined();
  });
});
