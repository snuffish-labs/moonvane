import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// AGENTS.md rule 7: rules use role tokens, so colour literals and Catppuccin names live in tokens.css only.

const src = fileURLToPath(new URL("../../src", import.meta.url));
const allowed = join(src, "ui", "tokens.css");

// The example's made-up work items and code hold numbers like #4211 and colours, and none of it styles anything.
const exampleData = /^renderer\/example\/(?:[\w-]+-data|cart)\.ts$/;

// A demonstration names the example's work items (`#4211 Date filter`), so four digits after a # are one of those there.
const demonstrations = /^renderer\/(?:example\/starts|tour\/features)\//;
const withoutItems = (name: string, text: string) =>
  demonstrations.test(name.replaceAll("\\", "/")) ? text.replace(/#\d{4}\b/g, "") : text;

const sources = readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.(css|tsx?)$/.test(f) && !exampleData.test(f.replaceAll("\\", "/")))
  .map((f) => ({ name: relative(src, join(src, f)), text: readFileSync(join(src, f), "utf8") }));

const literal = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|--ctp-/gi;

function colourLiterals(text: string): string[] {
  return [...text.matchAll(literal)].map((m) => m[0]);
}

// A variable is defined by a declaration in CSS (`--x:`), a quoted name in TS (`{ "--x": 1 }`, `setProperty("--x")`)
// or a template's fixed prefix (`--pane-${side}`), which stands for every name that starts with it.
function definedVariables(texts: string[]): { names: Set<string>; prefixes: string[] } {
  const names = new Set<string>();
  const prefixes: string[] = [];
  for (const text of texts) {
    for (const m of text.matchAll(/(--[\w-]+)\s*:|["'](--[\w-]+)["']/g)) names.add(m[1] ?? m[2] ?? "");
    for (const m of text.matchAll(/`(--[\w-]+)\$\{/g)) prefixes.push(m[1] ?? "");
  }
  return { names, prefixes };
}

// `var(--code-${role})` names no single variable; only a full name is checked.
function usedVariables(text: string): string[] {
  return [...text.matchAll(/var\(\s*(--[\w-]+)(\$\{)?/g)].flatMap((m) => (m[2] || !m[1] ? [] : [m[1]]));
}

// Set by ui-sdk's popup positioning on the popup element, not by our code.
const library = new Set(["--anchor-width", "--available-height", "--available-width"]);

describe("role tokens only", () => {
  it("finds hex, colour functions and Catppuccin variables, and leaves role tokens alone", () => {
    expect(colourLiterals("color: #cba6f7; background: rgb(0 0 0 / 0.4); fill: var(--ctp-mauve);")).toEqual([
      "#cba6f7",
      "rgb(",
      "--ctp-",
    ]);
    expect(colourLiterals("color: var(--fg-2); background: var(--surface-raised);")).toEqual([]);
  });

  it("keeps colour literals out of every source file but tokens.css", () => {
    const offenders = sources
      .filter((f) => join(src, f.name) !== allowed)
      .flatMap((f) => colourLiterals(withoutItems(f.name, f.text)).map((hit) => `${f.name}: ${hit}`));
    expect(offenders).toEqual([]);
  });
});

describe("defined variables only", () => {
  it("reads definitions from CSS, quoted names and template prefixes, and uses from var()", () => {
    const defined = definedVariables([
      ".a { --gap: 4px; }",
      'style={{ "--used": "40%" }}',
      "el.style.setProperty(`--pane-${side}`, v)",
    ]);
    expect([...defined.names]).toEqual(["--gap", "--used"]);
    expect(defined.prefixes).toEqual(["--pane-"]);
    expect(usedVariables("gap: var(--gap); width: var( --pane-w ); color: `var(--code-${role})`")).toEqual([
      "--gap",
      "--pane-w",
    ]);
  });

  it("uses no variable that nothing defines, so a misspelt token fails here instead of styling nothing", () => {
    const defined = definedVariables(sources.map((f) => f.text));
    const known = (name: string) =>
      defined.names.has(name) || library.has(name) || defined.prefixes.some((p) => name.startsWith(p));
    const offenders = sources.flatMap((f) =>
      usedVariables(f.text)
        .filter((name) => !known(name))
        .map((name) => `${f.name}: ${name}`),
    );
    expect(offenders).toEqual([]);
  });
});

// DESIGN.md's Layers: a raw z-index can't be compared with the others, so each layer is a token in tokens.css.
function rawLayers(text: string): string[] {
  return [...text.matchAll(/z-index:\s*([^;]+);/g)]
    .map((m) => m[1] ?? "")
    .filter((v) => !/^var\(--z-[\w-]+\)$/.test(v));
}

describe("layer tokens only", () => {
  it("finds a z-index that isn't a layer token", () => {
    expect(rawLayers(".a { z-index: 2; } .b { z-index: var(--z-popover); } .c { z-index: var(--x); }")).toEqual([
      "2",
      "var(--x)",
    ]);
  });

  it("keeps every z-index on a layer token", () => {
    const offenders = sources.flatMap((f) => rawLayers(f.text).map((v) => `${f.name}: ${v}`));
    expect(offenders).toEqual([]);
  });
});

// DESIGN.md's Strokes: a line's width comes from the stroke scale in tokens.css, so icons and pictures stay alike.
// An SVG attribute in TSX can't hold a var(), so a strokeWidth written as a literal there is always raw.
function rawStrokes(text: string): string[] {
  const css = [...text.matchAll(/stroke-width:\s*([^;]+);/g)].map((m) => m[1] ?? "");
  const tsx = [...text.matchAll(/strokeWidth=(?:"([^"]*)"|\{\s*([\d.]+)\s*\})/g)].map((m) => m[1] ?? m[2] ?? "");
  return [...css, ...tsx].filter((v) => !v.includes("var(--"));
}

describe("stroke tokens only", () => {
  it("finds a stroke-width that uses no token", () => {
    expect(
      rawStrokes(
        ".a { stroke-width: 1.4; } .b { stroke-width: var(--stroke-2); } .c { stroke-width: calc(var(--rule) * 2); }",
      ),
    ).toEqual(["1.4"]);
  });

  it("finds a strokeWidth attribute in TSX written as a literal, not one worked out from the drawing", () => {
    expect(rawStrokes('<path strokeWidth="1.4" /><path strokeWidth={1.5} /><path strokeWidth={cut.stroke} />')).toEqual(
      ["1.4", "1.5"],
    );
  });

  it("keeps every stroke-width outside tokens.css on a token", () => {
    const offenders = sources
      .filter((f) => join(src, f.name) !== allowed)
      .flatMap((f) => rawStrokes(f.text).map((v) => `${f.name}: ${v}`));
    expect(offenders).toEqual([]);
  });
});

// A weight fonts.ts doesn't load renders as a neighbouring one, so the design's weight silently isn't the one shown.
function weights(text: string): string[] {
  return [...text.matchAll(/font(?:-weight)?:\s*(\d{3})\b/g)].map((m) => m[1] ?? "");
}

describe("loaded font weights only", () => {
  it("reads weights from font-weight and the font shorthand", () => {
    expect(weights("font-weight: 600; font: 500 var(--text-sm) / 1 var(--font-ui); font-size: 400px;")).toEqual([
      "600",
      "500",
    ]);
  });

  it("uses only the Figtree weights fonts.ts loads", () => {
    const fonts = readFileSync(join(src, "ui", "fonts.ts"), "utf8");
    const loaded = new Set([...fonts.matchAll(/@fontsource\/figtree\/(\d{3})\.css/g)].map((m) => m[1]));
    const offenders = sources.flatMap((f) =>
      weights(f.text)
        .filter((w) => !loaded.has(w))
        .map((w) => `${f.name}: ${w}`),
    );
    expect(offenders).toEqual([]);
  });
});
