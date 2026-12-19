import { describe, expect, it } from "vitest";
import {
  applyJsonPatch,
  applySurfacePatch,
  applyUiAction,
  combineMixedOptions,
  extractInitialUi,
  extractTokens,
  parseAndValidateSurface,
  parsePatch,
} from "../src/index.js";

describe("state, patch, and mix reducers", () => {
  it("extracts initial $ui state and design tokens from a validated surface", () => {
    const { surface } = parseAndValidateSurface(`
      surface "s" {
        state { filter="all", count=3, open=false }
        tokens { --accent "#89b4fa", --radius "6px" }
        text "hello"
      }
    `);
    expect(extractInitialUi(surface!)).toEqual({ filter: "all", count: 3, open: false });
    expect(extractTokens(surface!)).toEqual({ "--accent": "#89b4fa", "--radius": "6px" });
  });

  it("applies RFC 6902 JSON Patch immutably and rejects prototype keys", () => {
    const initial = { step: 1, items: ["a", "b"], nested: { ok: true } };
    const next = applyJsonPatch(initial, [
      { op: "replace", path: "/step", value: 2 },
      { op: "add", path: "/items/-", value: "c" },
      { op: "remove", path: "/nested/ok" },
      { op: "add", path: "/__proto__/polluted", value: true },
    ]);

    expect(initial.step).toBe(1);
    expect(initial.items).toEqual(["a", "b"]);
    expect(next).toEqual({ step: 2, items: ["a", "b", "c"], nested: {} });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("applies local $ui set and toggle actions immutably", () => {
    const ui0 = { filter: "all", open: false };
    const ui1 = applyUiAction(ui0, {
      kind: "call",
      name: "toggle",
      args: [{ kind: "var", root: "ui", path: ["open"] }],
    });
    const ui2 = applyUiAction(ui1, {
      kind: "call",
      name: "set",
      args: [
        { kind: "var", root: "ui", path: ["filter"] },
        { kind: "string", value: "waiting" },
      ],
    });
    expect(ui0).toEqual({ filter: "all", open: false });
    expect(ui2).toEqual({ filter: "waiting", open: true });
  });

  it("parses and applies surgical DSL patches to both $data and AST nodes", () => {
    const { surface } = parseAndValidateSurface(`
      surface "run-plan" {
        list id="steps" {
          row id="s1" title="Parse" badge="running" tone=accent
          row id="s2" title="Drop me"
        }
      }
    `);

    const parsed = parsePatch(`
      patch "run-plan" {
        data /step = 3
        set @s1.badge "done"
        set @s1.tone ok
        remove @s2
        append @steps {
          row id="s3" title="Validate" badge="running"
        }
        remove @ghost
      }
    `);
    expect(parsed.diagnostics).toEqual([]);

    const applied = applySurfacePatch(surface!, { step: 1 }, parsed.patch!);
    expect(applied.data).toEqual({ step: 3 });
    expect(applied.applied).toBe(5);
    expect(applied.missing).toEqual(["ghost"]);

    const list = applied.surface.children[0]!;
    expect(list.children.map((c) => c.id ?? c.props.id)).toEqual(["s1", { kind: "string", value: "s3" }]);
    expect(list.children[0]!.props.badge).toEqual({ kind: "string", value: "done" });
    expect(list.children[0]!.props.tone).toEqual({ kind: "ident", value: "ok" });
  });

  it("combines mixed parts from multiple options cleanly without mutating the source surface", () => {
    const { surface } = parseAndValidateSurface(`
      surface "header" {
        options mixable=true {
          option "a" title="A" {
            part "top" { text "A Top" }
            part "meta" { badge "A Meta" }
          }
          option "b" title="B" {
            part "top" { text "B Top" }
            part "meta" { badge "B Meta" }
          }
        }
      }
    `);

    const combined = combineMixedOptions(surface!, "b", { top: "b", meta: "a" });
    expect(combined).not.toBeNull();
    expect(combined!.children[0]!.children[0]!.args[0]).toEqual({ kind: "string", value: "B Top" });
    expect(combined!.children[1]!.children[0]!.args[0]).toEqual({ kind: "string", value: "A Meta" });

    // Source option B stays untouched.
    const origB = surface!.children[0]!.children[1]!;
    expect(origB.children[1]!.children[0]!.args[0]).toEqual({ kind: "string", value: "B Meta" });
  });
});
