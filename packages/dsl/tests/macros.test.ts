import { describe, expect, it } from "vitest";
import {
  applySurfacePatch,
  type DslNode,
  type MacroSet,
  parseAndValidateSurface,
  parseMacros,
  parsePatch,
  printSurface,
} from "../src/index.js";

function macrosOf(src: string): MacroSet {
  const { macros, diagnostics } = parseMacros(src);
  if (diagnostics.length > 0) throw new Error(JSON.stringify(diagnostics));
  return macros;
}

const STAT = `define "stat" params=["label", "value"] {
  card title=$param.label { text id="value" $param.value role=title }
}`;

function open(body: string, macros: MacroSet): DslNode {
  const { surface, diagnostics } = parseAndValidateSurface(`surface "s" {\n${body}\n}`, macros);
  if (!surface || diagnostics.length > 0) throw new Error(JSON.stringify(diagnostics));
  return surface;
}

const errorsOf = (body: string, macros: MacroSet) =>
  parseAndValidateSurface(`surface "s" {\n${body}\n}`, macros).diagnostics.map((d) => `${d.line} ${d.code}`);

const ids = (node: DslNode): string[] => [node.id ?? "", ...node.children.flatMap(ids)];

describe("macros", () => {
  it("turns a call into the macro's block, with its values and with ids of its own", () => {
    const surface = open(
      'stat label="Open" value=$data.open\nstat label="Done" value=3\nstat id="late" label="Late" value=1',
      macrosOf(STAT),
    );
    expect(printSurface(surface, {})).toBe(`surface "s" {
  card title="Open" id="stat-1" {
    text $data.open id="stat-1.value" role=title
  }
  card title="Done" id="stat-2" {
    text 3 id="stat-2.value" role=title
  }
  card title="Late" id="late" {
    text 1 id="late.value" role=title
  }
}
`);
  });

  it("fills params in lists and actions, and reads into one that is a binding", () => {
    const macros = macrosOf(`define "line" params=["row", "act", "tab"] {
      hstack {
        text $param.row.title
        button "Go" on-click=$param.act
        button "Tab" on-click=set($ui.tab, $param.tab)
        select bind=$ui.tab options=["all", $param.tab]
      }
    }`);
    const printed = printSurface(
      open('each $data.rows { line row=$item act=emit("go", $item.id) tab="new" }', macros),
      {},
    );
    expect(printed).toContain("text $item.title");
    expect(printed).toContain('on-click=emit("go", $item.id)');
    expect(printed).toContain('on-click=set($ui.tab, "new")');
    expect(printed).toContain('options=["all", "new"]');
    expect(errorsOf('line row="x" act=refresh2() tab="new"', macros)).toEqual([
      "2 invalid-macro-param",
      "2 unknown-action",
    ]);
  });

  it("opens macros inside macros, with the inner ids under the outer one", () => {
    const macros = macrosOf(`${STAT}\ndefine "pair" params=["a"] {
      hstack { stat label="A" value=$param.a; stat id="b" label="B" value=2 }
    }\ndefine "alias" params=["a"] { pair a=$param.a }`);
    expect(ids(open("alias a=1", macros))).toEqual([
      "s",
      "alias-1.pair-1",
      "alias-1.pair-1.stat-1",
      "alias-1.pair-1.stat-1.value",
      "alias-1.pair-1.b",
      "alias-1.pair-1.b.value",
    ]);
  });

  it("keeps an option's name for picks, and leaves a state key named as a macro alone", () => {
    const macros = macrosOf(
      'define "choice" params=["name"] { option $param.name title=$param.name { text id="t" "x" } }',
    );
    const surface = open('state { choice=1 }\noptions { choice name="a"; choice name="b" }', macros);
    expect(ids(surface)).toEqual(expect.arrayContaining(["a", "b", "choice-1.t", "choice-2.t"]));
    expect(surface.children[0]?.children[0]?.kind).toBe("choice");
  });

  it("says at the call what is wrong with it", () => {
    const macros = macrosOf(`${STAT}\ndefine "tag" params=["tone"] { badge "x" tone=$param.tone }`);
    expect(errorsOf('\nstat "Open" label="Open" color=red { text "x" }', macros)).toEqual([
      "3 macro-args",
      "3 macro-children",
      "3 missing-macro-param",
      "3 unknown-macro-param",
    ]);
    expect(errorsOf("\n\ntag tone=pink", macros)).toEqual(["4 invalid-enum"]);
    expect(errorsOf('stat id="x" label="A" value=1\nstat id="x" label="A" value=1', macros)).toEqual([
      "3 duplicate-id",
      "3 duplicate-id",
    ]);
    expect(errorsOf("text $param.label", macros)).toEqual(["2 invalid-var-root"]);
  });

  it("refuses a surface that macros make too large", () => {
    const levels = Array.from({ length: 12 }, (_, i) => `define "m${i + 1}" { vstack { m${i}; m${i} } }`);
    const { diagnostics } = parseMacros(`define "m0" { text "x" }\n${levels.join("\n")}`);
    expect(new Set(diagnostics.map((d) => d.code))).toEqual(new Set(["macro-too-large"]));
  });

  it.each([
    ['text "x"', "found 'text'"],
    ['define "card" { text "x" }', "already a primitive"],
    ['define "a b" { text "x" }', "one name"],
    ['define "a" { text "x" }\ndefine "a" { text "y" }', "defined twice"],
    ['define "a" { text "x"; text "y" }', "one node"],
    ['define "a" { text id="t" "x" }', "gets its id from the call"],
    ['define "a" params=["id"] { text "x" }', "different names"],
    ['define "a" params=["x"] { text $param.y }', "$param.y is not in params=[x]"],
    ['define "a" params=["x"] { when "$param.x == 1" { text "x" } }', "inside a string"],
    ['define "a" { b }\ndefine "b" { a }', "a > b > a calls itself"],
    ['define "a" { html "x" }', "Unknown primitive 'html'"],
    ['define "a" params=["x"] { text $param.x rol=title }', "Unknown prop 'rol'"],
  ])("refuses %s", (src, message) => {
    expect(parseMacros(src).diagnostics.map((d) => d.message)).toEqual(
      expect.arrayContaining([expect.stringContaining(message)]),
    );
  });

  it("lets a patch append and replace with calls, and never gives out an id twice", () => {
    const macros = macrosOf(STAT);
    const surface = open('stat label="A" value=1\nstat label="B" value=2', macros);
    const patched = (dsl: string) => {
      const { patch, diagnostics } = parsePatch(`patch "s" {\n${dsl}\n}`);
      if (!patch) throw new Error(JSON.stringify(diagnostics));
      return applySurfacePatch(surface, {}, patch, new Set(), macros);
    };
    const res = patched(
      'remove @stat-1\nappend @s { stat label="C" value=3 }\nreplace @stat-2 { stat label="B2" value=4 }',
    );
    expect(res.diagnostics).toEqual([]);
    expect(ids(res.surface)).toEqual(["s", "stat-2", "stat-2.value", "stat-3", "stat-3.value"]);
    expect(patched('append @s { stat label="C" }').diagnostics).toMatchObject([
      { code: "missing-macro-param", line: 2 },
    ]);
  });
});
