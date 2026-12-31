import { describe, expect, it } from "vitest";
import {
  applySurfacePatch,
  type DslNode,
  parseAndValidateSurface,
  parsePatch,
  printedData,
  printSurface,
} from "../src/index.js";

function surfaceOf(src: string): DslNode {
  const { surface, diagnostics } = parseAndValidateSurface(src);
  if (!surface || diagnostics.length > 0) throw new Error(JSON.stringify(diagnostics));
  return surface;
}

/** The tree without the places in the source, which printing moves. */
const shape = ({ kind, id, args, props, children }: DslNode): unknown => ({
  kind,
  id,
  args,
  props,
  children: children.map(shape),
});

describe("printSurface", () => {
  it("prints source that reads back as the same surface", () => {
    const surface = surfaceOf(`surface "s" title="A \\"quoted\\" \\\\ title" wait=true {
      state { step=2, filter="all" }
      tokens { --accent "#89b4fa"; --gap 8 }
      button "Next" variant=primary on-click=set($ui.step, 3)
      when "$ui.step == 2" { text "Two\\tlines" }
      each $data.rows { text $item.name }
      code lang="ts" """
const a = "x";
  const b = \\n;
"""
      code "ends with a quote\\n\\"" lang="ts"
      code "holds \\"\\"\\"\\nthree" lang="ts"
      options { option "a" title="A" recommended=true pros=["fast", "small"] { part "top" { text "Top" } } }
    }`);
    expect(shape(surfaceOf(printSurface(surface, {})))).toEqual(shape(surface));
  });

  it("keeps very small and very large numbers", () => {
    const surface = surfaceOf(`surface "s" { state { small=0.00000012; large=1${"0".repeat(22)} } }`);
    expect(shape(surfaceOf(printSurface(surface, {})))).toEqual(shape(surface));
  });

  it("prints what a patch made of the surface", () => {
    const surface = surfaceOf(`surface "s" { text "Old" id=t; text "Gone" id=g }`);
    const { patch } = parsePatch(`patch "s" { set @t.tone warn; remove @g; append @s { text "New" id=n } }`);
    if (!patch) throw new Error("No patch");
    const patched = applySurfacePatch(surface, {}, patch, new Set());
    expect(patched.diagnostics).toEqual([]);
    expect(printSurface(patched.surface, {})).toBe(
      'surface "s" {\n  text "Old" id=t tone=warn\n  text "New" id=n\n}\n',
    );
  });

  it("keeps the data in a comment and leaves out the surface it replaced", () => {
    const text = printSurface(surfaceOf(`surface "s" replaces="old" { text $data.note }`), { note: "a\nb" });
    expect(text).toBe('# $data: {"note":"a\\nb"}\nsurface "s" {\n  text $data.note\n}\n');
    expect(surfaceOf(text).id).toBe("s");
  });

  it("keeps the id a replaced node took over, so what names it still finds it", () => {
    const surface = surfaceOf(`surface "s" {
      recommend "redis"
      options { option "redis" title="Redis" { part "top" { text "Top" } } }
      text "Old"
    }`);
    const { patch } = parsePatch(`patch "s" {
      replace @redis { option title="Redis 8" { part "top" { text "New" } } }
      replace @redis.top { part name="Top" { text "Newer" } }
      replace @s.text-2 { text "Automatic" }
    }`);
    if (!patch) throw new Error("No patch");
    const patched = applySurfacePatch(surface, {}, patch, new Set());
    expect(patched.diagnostics).toEqual([]);
    const text = printSurface(patched.surface, {});
    expect(text).toContain('option id="redis" title="Redis 8"');
    expect(text).toContain('text "Automatic"\n');
    const again = surfaceOf(text).children[1]?.children[0];
    expect([again?.id, again?.children[0]?.id]).toEqual(["redis", "redis.top"]);
  });

  it("leaves out what a live feed filled in, which is only true where it was shown", () => {
    const surface = surfaceOf(`surface "s" feeds=["git.status"] { text $data.git.status.branch }`);
    const status = { branch: "secret-plan", files: ["private.txt"] };
    expect(printSurface(surface, { git: { status } })).toMatch(/^surface "s"/);
    expect(printSurface(surface, { git: { status, note: "mine" }, n: 1 })).toMatch(
      /^# \$data: \{"git":\{"note":"mine"\},"n":1\}\n/,
    );
  });
});

describe("printedData", () => {
  it("reads back the data a printed surface showed, also under a template's own comment lines", () => {
    const surface = surfaceOf(`surface "s" { text $data.note }`);
    const printed = printSurface(surface, { note: "late", days: [1, 2] });
    expect(printedData(printed)).toEqual({ note: "late", days: [1, 2] });
    expect(printedData(`# template: Late orders\n# when: A week of orders\n${printed}`)).toEqual({
      note: "late",
      days: [1, 2],
    });
  });

  it("has no data for a source without the line, or with one after the surface begins", () => {
    expect(printedData('surface "s" { text "a" }')).toEqual({});
    expect(printedData('surface "s" {\n# $data: {"a":1}\n text "a" }')).toEqual({});
  });

  it("says so when the line holds no JSON object", () => {
    expect(() => printedData('# $data: {"a":\nsurface "s" {}')).toThrow();
    expect(() => printedData('# $data: [1]\nsurface "s" {}')).toThrow("holds no JSON object");
  });
});
