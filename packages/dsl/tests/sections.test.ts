import { describe, expect, it } from "vitest";
import { applySurfacePatch, parseAndValidateSurface, parseMacros, parsePatch, sectionOwners } from "../src/index.js";

const SHARED = `
surface "mig" {
  text id="intro" "Two parts"
  card id="api" title="API" owner="api" { text id="a1" "Routes" }
  part "web" owner="web" { text id="w1" "Pages" }
}`;

/** The codes and messages of what `owner` gets back for a patch on SHARED; empty when it all applies. */
function patchAs(owner: string, ops: string) {
  const { surface } = parseAndValidateSurface(SHARED);
  const { patch, diagnostics } = parsePatch(`patch "mig" { ${ops} }`);
  if (!surface || !patch) throw new Error(diagnostics.map((d) => d.message).join("; "));
  return applySurfacePatch(surface, { web: { done: 1 } }, patch, undefined, undefined, owner);
}

describe("sections with an owner", () => {
  it("names each owner once, from cards and parts", () => {
    const { surface, diagnostics } = parseAndValidateSurface(
      'surface "s" { card owner="a" { text "1" }; part "p" owner="b" { text "2" }; card owner="a" { text "3" } }',
    );
    expect(diagnostics).toEqual([]);
    expect(surface && sectionOwners(surface)).toEqual(["a", "b"]);
  });

  it.each([
    ["a binding", 'card owner=$data.who { text "x" }', "invalid-owner"],
    ["a name $data can't use as a key", 'card owner="api worker" { text "x" }', "invalid-owner"],
    ["a feed's key", 'card owner="git" { text "x" }', "invalid-owner"],
    ["a key no path may hold", 'card owner="constructor" { text "x" }', "invalid-owner"],
    ["a loop", 'each in=$data.x { card owner="api" { text "x" } }', "invalid-owner"],
    ["a section inside a section", 'card owner="api" { vstack { card owner="web" { text "x" } } }', "nested-owner"],
    ["another primitive", 'vstack owner="api" { text "x" }', "unknown-prop"],
  ])("rejects an owner on %s", (_what, dsl, code) => {
    expect(parseAndValidateSurface(`surface "s" { ${dsl} }`).diagnostics.map((d) => d.code)).toEqual([code]);
  });

  it("lets a worker change its section, what is inside it and its own data", () => {
    const res = patchAs(
      "api",
      'set @api.tone ok; append @api { text id="a2" "Jobs" }; set @a2.role muted; remove @a1; data /api/done = 2',
    );
    expect(res.diagnostics).toEqual([]);
    expect(res.applied).toBe(5);
    expect(res.data).toEqual({ web: { done: 1 }, api: { done: 2 } });
  });

  it.each([
    ["another worker's node", "set @w1.role muted"],
    ["a node in no section", "remove @intro"],
    ["the surface itself", 'append @mig { text "x" }'],
    ["another worker's data", "data /web/done = 9"],
    ["another worker's data, to remove it", "data-remove /web"],
    ["data whose key only starts like its own", "data /api2 = 1"],
    ["its section as a whole", "remove @api"],
    ["its section, for another node", 'replace @api { text "x" }'],
    ["its section's owner", 'set @api.owner "web"'],
    ["the surface's recommendation", 'append @api { vstack { recommend "b" confidence=low } }'],
    ["the surface's tokens", 'replace @a1 { tokens { --accent "red" } }'],
  ])("refuses a worker %s, and applies nothing", (_what, ops) => {
    const res = patchAs("api", `data /api/done = 2; ${ops}`);
    expect(res.diagnostics.map((d) => d.code)).toEqual(["not-your-section"]);
    expect(res.data).toEqual({ web: { done: 1 } });
  });

  it("doesn't let a worker put another's section inside its own", () => {
    const res = patchAs("api", 'append @api { card owner="web" { text "x" } }');
    expect(res.diagnostics.map((d) => d.code)).toEqual(["nested-owner"]);
  });

  it("lets a project's macro take the owner as a param", () => {
    const { macros, diagnostics } = parseMacros(
      'define "worker" params=["who"] { card owner=$param.who { text "x" } }',
    );
    expect(diagnostics).toEqual([]);
    const { surface } = parseAndValidateSurface('surface "s" { worker who=api }', macros);
    expect(surface && sectionOwners(surface)).toEqual(["api"]);
    expect(parseAndValidateSurface('surface "s" { worker who="git" }', macros).valid).toBe(false);
  });

  it("still only names a target that isn't there", () => {
    expect(patchAs("api", "set @gone.role muted").missing).toEqual(["gone"]);
  });
});
