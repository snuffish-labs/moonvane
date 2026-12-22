import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ACTION_VERBS, PRIMITIVE_NAMES } from "@moonvane/dsl";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..", "..");
const doc = readFileSync(resolve(root, "docs/reference/dsl-surfaces.md"), "utf8");

function tableFirstColumn(markdown: string, heading: string, stopHeading: string): string[] {
  const start = markdown.indexOf(heading);
  const end = markdown.indexOf(stopHeading, start + heading.length);
  const slice = start === -1 ? "" : end === -1 ? markdown.slice(start) : markdown.slice(start, end);
  return [...slice.matchAll(/^\| `([a-z][a-z0-9-]*)` \|/gm)].map((m) => m[1] ?? "");
}

// docs/reference/dsl-surfaces.md is the reference page readers trust, so it must match @moonvane/dsl's schema.
describe("docs/reference/dsl-surfaces.md", () => {
  it("lists every DSL primitive in PRIMITIVE_NAMES and no extras", () => {
    const documented = tableFirstColumn(doc, "## Primitives", "## Actions and expressions").sort();
    expect(documented).toEqual([...PRIMITIVE_NAMES].sort());
  });

  it("lists every action verb in ACTION_VERBS and no extras", () => {
    const documented = tableFirstColumn(doc, "## Actions and expressions", "## Tools, patches and AG-UI events").sort();
    expect(documented).toEqual([...ACTION_VERBS].sort());
  });
});
