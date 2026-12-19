import { describe, expect, it } from "vitest";
import { parseDsl } from "../src/index.js";

describe("parseDsl", () => {
  it("parses nested surfaces, props, lists, vars, and call actions", () => {
    const src = `
      surface "sidebar-header" slot=stage wait=true {
        state { filter="all", menuOpen=false }
        frame kit=kladler width=360 {
          bar density=compact {
            text "Workspaces" role=heading editable=true
            tabs bind=$ui.filter items=["all", "waiting"]
            spacer
            button icon=more on-click=toggle($ui.menuOpen)
          }
          when "$ui.menuOpen" {
            popover {
              row title="New workspace" kbd="⌘N" on-click=emit("new-ws", "sidebar")
            }
          }
        }
      }
    `;

    const res = parseDsl(src);
    expect(res.diagnostics).toEqual([]);
    expect(res.incomplete).toBe(false);
    expect(res.nodes).toHaveLength(1);

    const surface = res.nodes[0]!;
    expect(surface.kind).toBe("surface");
    expect(surface.args[0]).toEqual({ kind: "string", value: "sidebar-header" });
    expect(surface.props.slot).toEqual({ kind: "ident", value: "stage" });
    expect(surface.props.wait).toEqual({ kind: "boolean", value: true });

    const stateNode = surface.children[0]!;
    expect(stateNode.kind).toBe("state");
    expect(stateNode.children.map((c) => [c.kind, c.args[0]])).toEqual([
      ["filter", { kind: "string", value: "all" }],
      ["menuOpen", { kind: "boolean", value: false }],
    ]);

    const bar = surface.children[1]!.children[0]!;
    const button = bar.children[3]!;
    expect(button.props["on-click"]).toEqual({
      kind: "call",
      name: "toggle",
      args: [{ kind: "var", root: "ui", path: ["menuOpen"] }],
    });
  });

  it("recovers from syntax errors in one statement and still parses siblings", () => {
    const src = `
      surface "demo" {
        text "before"
        123 broken line
        button label="after"
      }
    `;
    const res = parseDsl(src);
    expect(res.diagnostics.length).toBeGreaterThan(0);
    expect(res.diagnostics[0]?.code).toBe("expected-node");

    const children = res.nodes[0]?.children ?? [];
    expect(children.map((c) => c.kind)).toEqual(["text", "button"]);
  });

  it("flags unclosed blocks, lists, and calls in strict mode", () => {
    const res = parseDsl('surface "s" { tabs items=["a"');
    expect(res.incomplete).toBe(true);
    const codes = res.diagnostics.map((d) => d.code);
    expect(codes).toContain("unclosed-list");
    expect(codes).toContain("unclosed-block");
  });

  it("enforces maximum nesting depth instead of overflowing the stack", () => {
    const deep = `${"vstack { ".repeat(80)}text "leaf"${" }".repeat(80)}`;
    const res = parseDsl(deep);
    expect(res.diagnostics.some((d) => d.code === "max-depth")).toBe(true);
  });
});
