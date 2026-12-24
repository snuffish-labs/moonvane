import { describe, expect, it } from "vitest";
import {
  applyJsonPatch,
  applySurfacePatch,
  applyUiAction,
  combineMixedOptions,
  type DslNode,
  dslValueToJson,
  extractInitialUi,
  extractTokens,
  parseAndValidateSurface,
  parsePatch,
  sourcesOf,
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

  it("sets what a value stands for where the action is, and null when it stands for nothing", () => {
    const set = (path: string[]) =>
      applyUiAction(
        {},
        {
          kind: "call",
          name: "set",
          args: [
            { kind: "var", root: "ui", path: ["picked"] },
            { kind: "var", root: "item", path },
          ],
        },
        { data: {}, item: { id: "ship" } },
      );
    expect(set(["id"])).toEqual({ picked: "ship" });
    expect(set(["name"])).toEqual({ picked: null });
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
    expect(list.children.map((c) => c.id)).toEqual(["s1", "s3"]);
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

describe("patched surfaces are checked as opened ones", () => {
  const open = (body: string) => {
    const { surface, diagnostics } = parseAndValidateSurface(`surface "s" {\n${body}\n}`);
    expect(diagnostics).toEqual([]);
    return surface!;
  };
  const apply = (surface: DslNode, ops: string) => {
    const { patch, diagnostics } = parsePatch(`patch "s" {\n${ops}\n}`);
    expect(diagnostics).toEqual([]);
    return applySurfacePatch(surface, { step: 1 }, patch!);
  };
  const idsOf = (node: DslNode): (string | undefined)[] => [node.id, ...node.children.flatMap(idsOf)];

  it("gives appended nodes ids at every level, so replies and later patches reach them", () => {
    const first = apply(
      open('vstack id="v" {}'),
      'append @v { frame id="f" source="src/App.tsx:1" { text "Hi"; option "a" { part "top" {} } } }',
    );
    expect(first.diagnostics).toEqual([]);
    expect(idsOf(first.surface)).toEqual(["s", "v", "f", "f.text-0", "a", "a.top"]);
    expect(sourcesOf(first.surface, { surfaceId: "s", comments: [{ target: "f.text-0", note: "?" }] })).toEqual({
      "f.text-0": "src/App.tsx:1",
    });

    const second = apply(first.surface, 'set @f.source "src/New.tsx"');
    expect(second).toMatchObject({ applied: 1, missing: [] });
  });

  it("lets a later op of the same patch target a node an earlier one added", () => {
    const res = apply(open('list id="l" {}'), 'append @l { row id="r" title="New" }\nset @r.badge "done"');
    expect(res).toMatchObject({ applied: 2, missing: [], diagnostics: [] });
    expect(res.surface.children[0]!.children[0]!.props.badge).toEqual({ kind: "string", value: "done" });
  });

  it("keeps every existing id when nodes move up, and gives a new node one that is free", () => {
    const surface = open('vstack id="v" { text id="gone" "a"; text "b"; text "c" }');
    const res = apply(surface, 'remove @gone\nappend @v { text "d" }');
    expect(idsOf(res.surface)).toEqual(["s", "v", "v.text-1", "v.text-2", "v.text-3"]);
    expect(res.surface.children[0]!.children.map((c) => c.args[0])).toMatchObject([
      { value: "b" },
      { value: "c" },
      { value: "d" },
    ]);
  });

  it("gives a new node an id that no existing node after it has", () => {
    const surface = open('list id="l" { text id="x" "a"; text id="l.text-0" "b" }\ntext id="x.text-0" "c"');
    const res = apply(surface, 'replace @x { vstack { text "new" } }');
    expect(idsOf(res.surface)).toEqual(["s", "l", "x", "x.text-1", "l.text-0", "x.text-0"]);
  });

  it("keeps the replaced node's id, unless the new node names its own", () => {
    const surface = open('row id="r" title="a"\noptions id="o" { option "a" { part "top" {} } }');
    expect(idsOf(apply(surface, 'replace @r { card title="b" }').surface)[1]).toBe("r");
    expect(idsOf(apply(surface, 'replace @r { card id="c" }').surface)[1]).toBe("c");
    expect(idsOf(apply(surface, 'replace @a { option "b" { part "top" {} } }').surface).slice(3)).toEqual([
      "b",
      "b.top",
    ]);
  });

  it("reaches a node by an automatic or part id, which has dots", () => {
    const surface = open('list id="l" { row title="a"; row title="b" }\noption "a" { part "top" {} }');
    const res = apply(
      surface,
      'remove @l.row-0\nreplace @l.row-1 { card title="c" }\nappend @a.top { text "d" }\nset @a.top.source "x.ts"',
    );
    expect(res).toMatchObject({ applied: 4, missing: [], diagnostics: [] });
    expect(idsOf(res.surface)).toEqual(["s", "l", "l.row-1", "a", "a.top", "a.top.text-0"]);
  });

  it("frees a removed node's id for a node added after it", () => {
    const res = apply(
      open('list id="l" { row id="r" title="old" }'),
      'remove @r\nappend @l { row id="r" title="new" }',
    );
    expect(res.diagnostics).toEqual([]);
    expect(idsOf(res.surface)).toEqual(["s", "l", "r"]);
  });

  it.each([
    ["an id in use after the new node", 'replace @x { row id="y" }', "duplicate-id"],
    ["an id in use before the new node", 'append @l { row id="x" }', "duplicate-id"],
    ["an unknown primitive", "append @l { div }", "unknown-primitive"],
    ["an unknown prop on a new node", "append @l { row colour=red }", "unknown-prop"],
    ["an unknown prop", 'set @x.colour "red"', "unknown-prop"],
    ["a value outside the enum", "set @x.tone loud", "invalid-enum"],
    ["a bound source", "set @f.source $data.file", "invalid-source"],
    ["children on a leaf", 'append @t { text "b" }', "unexpected-children"],
    ["a root that is no surface", 'replace @s { text "b" }', "expected-surface"],
    ["another surface id", 'replace @s { surface "other" {} }', "changed-surface-id"],
  ])("rejects %s at its line in the patch and changes nothing", (_, op, code) => {
    const surface = open('\n\n\nlist id="l" { row id="x"; row id="y" }\nframe id="f" {}\ntext id="t" "a"');
    const before = structuredClone(surface);
    const res = apply(surface, `data /step = 2\n${op}\nset @y.badge "done"`);
    expect(res.diagnostics.map((d) => [d.code, d.line])).toEqual([[code, 3]]);
    expect(res).toMatchObject({ data: { step: 1 }, applied: 0, missing: [] });
    expect(res.surface).toBe(surface);
    expect(surface).toEqual(before);
  });

  it("reports what is wrong with every op, not just the first", () => {
    const res = apply(open('row id="x"'), 'set @x.tone loud\nset @x.colour "red"');
    expect(res.diagnostics.map((d) => [d.code, d.line])).toEqual([
      ["invalid-enum", 2],
      ["unknown-prop", 3],
    ]);
  });
});

describe("patch diagnostics", () => {
  it.each([
    ["data step = 3", "invalid-patch-data"],
    ["data /step", "invalid-patch-data"],
    ['data-remove "step"', "invalid-patch-data-remove"],
    ["remove s1", "invalid-patch-remove"],
    ['set @s1 "done"', "invalid-patch-set"],
    ["set @s1.badge", "invalid-patch-set"],
    ['set @s1.id "s2"', "invalid-patch-set"],
    ["append @steps", "invalid-patch-append"],
    ["replace @steps", "invalid-patch-replace"],
    ["rename @s1", "unknown-patch-op"],
  ])("rejects `%s` as %s and keeps the valid ops beside it", (statement, code) => {
    const { patch, diagnostics } = parsePatch(`patch "p" {\n  data /ok = 1\n  ${statement}\n}`);
    expect(diagnostics.map((d) => [d.code, d.line])).toEqual([[code, 3]]);
    expect(patch?.ops).toEqual([{ op: "data", path: "/ok", value: 1 }]);
  });

  it("rejects a patch block with no surface id", () => {
    const { patch, diagnostics } = parsePatch("patch { data /step = 1 }");
    expect(patch).toBeNull();
    expect(diagnostics.map((d) => d.code)).toEqual(["missing-patch-id"]);
  });

  it("takes a quoted pointer for data and data-remove", () => {
    const { patch, diagnostics } = parsePatch('patch "p" { data "/a b" 1; data-remove "/old" }');
    expect(diagnostics).toEqual([]);
    expect(patch?.ops).toEqual([
      { op: "data", path: "/a b", value: 1 },
      { op: "data-remove", path: "/old" },
    ]);
  });
});

describe("JSON pointers into arrays", () => {
  const data = { items: ["a", "b"], rows: [{ n: 1, tag: "x" }] };

  it.each([
    ["add", "/items/-", ["a", "b", "z"]],
    ["add", "/items/1", ["a", "z", "b"]],
    ["add", "/items/2", ["a", "b", "z"]],
    ["replace", "/items/0", ["z", "b"]],
    ["replace", "/items/-", ["a", "b"]],
    ["replace", "/items/2", ["a", "b"]],
    ["add", "/items/3", ["a", "b"]],
    ["add", "/items/-1", ["a", "b"]],
    ["replace", "/items/1.5", ["a", "b"]],
    ["replace", "/items/x/y", ["a", "b"]],
  ] as const)("%s %s gives %j", (op, path, items) => {
    expect(applyJsonPatch(data, [{ op, path, value: "z" }]).items).toEqual(items);
  });

  it("writes and removes inside an array's element, and ignores an element that is not there", () => {
    const set = (path: string) => applyJsonPatch(data, [{ op: "replace", path, value: 2 }]).rows;
    expect(set("/rows/0/n")).toEqual([{ n: 2, tag: "x" }]);
    expect(set("/rows/1/n")).toEqual(data.rows);

    const remove = (path: string) => applyJsonPatch(data, [{ op: "remove", path }]);
    expect(remove("/items/0").items).toEqual(["b"]);
    expect(remove("/rows/0/tag").rows).toEqual([{ n: 1 }]);
    for (const path of ["/items/2", "/items/-", "/items/-1", "/rows/1/n", "/rows/0/nope", "/nope/0"]) {
      expect(remove(path), path).toEqual(data);
    }
    expect(data).toEqual({ items: ["a", "b"], rows: [{ n: 1, tag: "x" }] });
  });

  it("decodes ~0 and ~1, and ignores a path without a leading slash or one that would replace all of $data", () => {
    const next = applyJsonPatch({}, [
      { op: "add", path: "/a~1b/c~0d", value: 1 },
      { op: "add", path: "loose", value: 1 },
      { op: "replace", path: "", value: 1 },
    ]);
    expect(next).toEqual({ "a/b": { "c~d": 1 } });
  });
});

describe("dslValueToJson", () => {
  it.each([
    [{ kind: "string", value: "s" }, "s"],
    [{ kind: "ident", value: "ok" }, "ok"],
    [{ kind: "number", value: 3 }, 3],
    [{ kind: "boolean", value: false }, false],
    [{ kind: "null" }, null],
    [{ kind: "list", items: [{ kind: "number", value: 1 }, { kind: "null" }] }, [1, null]],
    [{ kind: "pointer", segments: ["a", "0"] }, "/a/0"],
    [{ kind: "var", root: "ui", path: ["tab", "id"] }, "$ui.tab.id"],
    [{ kind: "ref", target: "s1" }, "@s1"],
    [{ kind: "ref", target: "s1", prop: "badge" }, "@s1.badge"],
    [{ kind: "call", name: "emit", args: [] }, "emit"],
  ] as const)("turns %j into %j", (value, json) => {
    expect(dslValueToJson(value as unknown as Parameters<typeof dslValueToJson>[0])).toEqual(json);
  });
});
