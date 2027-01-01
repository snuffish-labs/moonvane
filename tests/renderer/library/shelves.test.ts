import { describe, expect, it } from "vitest";
import { macrosAt, mistakesIn } from "../../../src/renderer/library/shelves.js";
import type { ProjectShelf, Shelves } from "../../../src/shared/templates.js";

const shop = "/Users/you/Projects/shop-web";
const project = (folder: string, macrosSource?: string): ProjectShelf => ({
  ...{ folder, trusted: true, templates: [], macros: [], tokens: [], problems: [] },
  ...(macrosSource !== undefined && { macrosSource }),
});
const shelves: Shelves = {
  own: [],
  ownProblem: null,
  projects: [project("/blog"), project(shop, 'define "stat" params=["label"] { text $param.label }')],
};

describe("the mistakes in a template's source", () => {
  it("names each with its line", () => {
    const source = 'surface "late" title="Late" {\n  nonsense "y"\n  text "Hi"\n  rubbish\n}';
    expect(mistakesIn(source, macrosAt(shelves, { shelf: "own" })).map(({ line, col }) => [line, col])).toEqual([
      [2, 3],
      [4, 3],
    ]);
    expect(mistakesIn('surface "late" title="Late" {\n  text "Hi"', macrosAt(shelves, { shelf: "own" }))).not.toEqual(
      [],
    );
    expect(mistakesIn("# template: Late", macrosAt(shelves, { shelf: "own" }))).toEqual([
      { line: 1, col: 1, message: "Empty DSL surface" },
    ]);
  });

  it("goes by the macros of the template's own kit", () => {
    const source = 'surface "late" title="Late" {\n  stat label="Late"\n}';
    expect(mistakesIn(source, macrosAt(shelves, { shelf: "project", folder: shop }))).toEqual([]);
    expect(mistakesIn(source, macrosAt(shelves, { shelf: "project", folder: "/blog" }))).toMatchObject([{ line: 2 }]);
    expect(mistakesIn(source, macrosAt(shelves, { shelf: "own" }))).toMatchObject([{ line: 2 }]);
  });
});
