import { describe, expect, it } from "vitest";
import { parseDsl } from "../src/index.js";

const SAMPLE_SURFACE = `
surface "sidebar-header" title="Sidebar Header" slot=stage wait=true {
  recommend "b" confidence=medium why="Matches Review tab density." cost="Hides count until hover."
  state { filter="all", open=false }
  tokens { --accent "#89b4fa", --radius "6px" }

  options layout=columns mixable=true {
    option "a" title="Two-row header" {
      frame kit=kladler width=320 {
        part "top" {
          bar {
            text "Workspaces" role=heading editable=true
            spacer
            button icon=plus variant=primary label="New"
          }
        }
      }
    }
    option "b" title="Single compact bar" recommended=true {
      frame kit=kladler width=320 {
        part "top" {
          bar density=compact {
            text "Workspaces" role=heading editable=true
            badge "1" tone=warn
            spacer
            button icon=plus variant=ghost on-click=toggle($ui.open)
          }
        }
      }
    }
  }
  matrix criteria=["Clarity", "Density"] scale=5
}
`.trim();

function countNodes(nodes: ReturnType<typeof parseDsl>["nodes"]): number {
  let total = 0;
  for (const n of nodes) {
    total += 1 + countNodes(n.children);
  }
  return total;
}

describe("streaming parseDsl", () => {
  it("parses every 1-character prefix without throwing and reaches a clean final AST", () => {
    let maxNodes = 0;
    for (let i = 1; i <= SAMPLE_SURFACE.length; i++) {
      const prefix = SAMPLE_SURFACE.slice(0, i);
      const res = parseDsl(prefix, { streaming: true });
      const total = countNodes(res.nodes);
      if (total > maxNodes) maxNodes = total;
      if (i < SAMPLE_SURFACE.length) {
        // Most prefixes are inside the outer block so they should never crash.
        expect(Array.isArray(res.nodes)).toBe(true);
      } else {
        expect(res.incomplete).toBe(false);
        expect(res.diagnostics).toEqual([]);
        expect(res.nodes[0]?.incomplete).toBeUndefined();
      }
    }
    expect(maxNodes).toBeGreaterThan(15);
  });

  it("marks auto-closed blocks as incomplete mid-stream and clears incomplete on close", () => {
    const partial = 'surface "live" {\n  vstack {\n    text "hello';
    const mid = parseDsl(partial, { streaming: true });
    expect(mid.incomplete).toBe(true);
    expect(mid.diagnostics).toEqual([]);
    expect(mid.nodes[0]?.incomplete).toBe(true);
    expect(mid.nodes[0]?.children[0]?.children[0]?.args[0]).toEqual({ kind: "string", value: "hello" });

    const done = parseDsl(`${partial}"\n  }\n}`, { streaming: true });
    expect(done.incomplete).toBe(false);
    expect(done.diagnostics).toEqual([]);
  });

  it("never throws on arbitrary malformed chunks", () => {
    const junk = [
      "",
      "   ",
      "}}}}",
      'surface "x" { prop= }',
      "button on-click=set($ui.a, [1, 2",
      'code """unterminated multiline\nline 2',
      "@@@ $$$ /// === ((())) [[[]]]",
    ];
    for (const sample of junk) {
      expect(() => parseDsl(sample, { streaming: true })).not.toThrow();
      expect(() => parseDsl(sample, { streaming: false })).not.toThrow();
    }
  });
});
