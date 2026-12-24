// @vitest-environment jsdom
import { parseFlowchart } from "@moonvane/dsl";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutFlowchart } from "../../../src/renderer/surface/flow-layout.js";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

function layout(src: string) {
  const parsed = parseFlowchart(src);
  if ("error" in parsed) throw new Error(parsed.error);
  const placed = layoutFlowchart(parsed.chart);
  const at = (id: string) => {
    const node = placed.nodes.find((n) => n.id === id);
    if (!node) throw new Error(`no node ${id}`);
    return node;
  };
  return { ...placed, at };
}

describe("layoutFlowchart", () => {
  it("runs along the direction asked for", () => {
    const along = (dir: string) => {
      const { at } = layout(`flowchart ${dir}\na --> b`);
      return [Math.sign(at("b").x - at("a").x), Math.sign(at("b").y - at("a").y)];
    };
    expect([along("TD"), along("BT"), along("LR"), along("RL")]).toEqual([
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ]);
  });

  it("puts a node after everything that links to it, and copes with loops", () => {
    const { at } = layout("flowchart TD\na --> b --> c --> d\na --> d\nd --> a\nc --> c");
    expect([at("a").y, at("b").y, at("c").y, at("d").y]).toEqual(
      [at("a").y, at("b").y, at("c").y, at("d").y].sort((x, y) => x - y),
    );
    expect(at("d").y).toBeGreaterThan(at("c").y);
  });

  it("keeps nodes apart and inside the drawing", () => {
    const names = Array.from({ length: 9 }, (_, i) => `n${i}[A node with a longer label ${i}]`);
    const { nodes, width, height } = layout(
      `flowchart LR\nroot --> ${names.join(" & ")}\nn1 & n7 --> last\nroot --> last`,
    );
    for (const [i, a] of nodes.entries()) {
      expect(a.x - a.width / 2).toBeGreaterThanOrEqual(0);
      expect(a.x + a.width / 2).toBeLessThanOrEqual(width);
      expect(a.y - a.height / 2).toBeGreaterThanOrEqual(0);
      expect(a.y + a.height / 2).toBeLessThanOrEqual(height);
      for (const b of nodes.slice(i + 1)) {
        const apart =
          Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2;
        expect(apart, `${a.id} and ${b.id}`).toBe(true);
      }
    }
  });

  it("starts and ends each link at its own nodes, and keeps two between the same nodes apart", () => {
    const { edges, at } = layout("flowchart TD\na -->|there| b\nb -->|back| a");
    const [there, back] = edges;
    expect(there?.points[0]?.y).toBe(at("a").y + at("a").height / 2);
    expect(there?.points.at(-1)?.y).toBe(at("b").y - at("b").height / 2);
    expect(back?.points[0]?.y).toBe(at("b").y - at("b").height / 2);
    const apart = Math.abs((there?.labelAt.x ?? 0) - (back?.labelAt.x ?? 0));
    expect(apart).toBeGreaterThan(40);
  });

  it("gives long link labels room beside each other and inside the drawing", () => {
    const { edges, width } = layout(
      "flowchart TD\nq{Hit?} -->|a cache hit that is fresh| x\nq -->|a cache miss or a stale one| y",
    );
    const spans = edges
      .map((e) => [e.labelAt.x - (e.label?.length ?? 0) * 3, e.labelAt.x + (e.label?.length ?? 0) * 3] as const)
      .sort((a, b) => a[0] - b[0]);
    expect(spans[0]?.[0]).toBeGreaterThanOrEqual(0);
    expect(spans[1]?.[0]).toBeGreaterThan(spans[0]?.[1] ?? 0);
    expect(spans[1]?.[1]).toBeLessThanOrEqual(width);
  });

  it("gives wide characters the width they take", () => {
    const { at } = layout("flowchart TD\na[データベース] --> b[Database]");
    expect(at("a").width).toBeGreaterThan(6 * 12);
  });
});

describe("diagram", () => {
  const BODY = `"""
flowchart TD
  api[API] -->|reads| db[(Database)]
"""`;

  it("shows its nodes, reads its links aloud and takes a comment", () => {
    const onReply = vi.fn();
    render(
      <SurfaceRenderer
        dsl={`surface "s" title="S" wait=true { diagram id="arch" label="Architecture" ${BODY} }`}
        onReply={onReply}
      />,
    );
    const figure = screen.getByRole("figure", { name: "Architecture" });
    expect(within(figure).getByText("Database")).toBeTruthy();
    expect(within(figure).getByRole("listitem").textContent).toBe("API to Database: reads");

    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    fireEvent.click(within(figure).getByRole("button", { name: "Comment on arch" }));
    fireEvent.change(screen.getByLabelText("Comment note for arch"), { target: { value: "Add a cache" } });
    fireEvent.click(screen.getByRole("button", { name: /Send/ }));
    expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "arch", note: "Add a cache" }]);
  });

  it("draws the finished lines while Claude is still writing, without an alert", () => {
    render(
      <SurfaceRenderer
        streaming
        dsl={`surface "s" title="S" { diagram """\nflowchart TD\na[API] --> b[Cache]\nb --> c[Da`}
      />,
    );
    expect(screen.getByText("Cache")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with bind, picks the box pressed into $ui, shows it picked, and lets go when pressed again", () => {
    render(
      <SurfaceRenderer
        dsl={`surface "s" title="S" {
          state { q="" }
          diagram bind=$ui.q ${BODY}
          text $ui.q
        }`}
      />,
    );
    const api = screen.getByRole("button", { name: "API" });
    expect(api.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(api);
    expect(screen.getByText("api")).toBeTruthy();
    expect(api.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Database" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(api);
    expect(screen.queryByText("api")).toBeNull();
    expect(api.getAttribute("aria-pressed")).toBe("false");
  });

  it("sends the picked box's id in the reply's ui", () => {
    const onReply = vi.fn();
    render(
      <SurfaceRenderer
        dsl={`surface "s" title="S" wait=true { state { q="" }; diagram bind=$ui.q ${BODY} }`}
        onReply={onReply}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Database" }));
    fireEvent.click(screen.getByRole("button", { name: /Send/ }));
    expect(onReply.mock.calls[0]?.[0].ui).toEqual({ q: "db" });
  });

  it("without bind, draws plain boxes with no buttons in the figure", () => {
    render(<SurfaceRenderer dsl={`surface "s" title="S" { diagram label="Plain" ${BODY} }`} />);
    const figure = screen.getByRole("figure", { name: "Plain" });
    expect(within(figure).getByText("API")).toBeTruthy();
    expect(within(figure).queryAllByRole("button")).toEqual([]);
  });

  it("shows why a bound diagram can't be drawn, with its text", () => {
    render(
      <SurfaceRenderer
        dsl={'surface "s" title="S" { diagram value=$data.flow }'}
        data={{ flow: "flowchart TD\nsubgraph One" }}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Can't draw this diagram: line 2: 'subgraph' isn't supported");
    expect(screen.getByText(/subgraph One/, { selector: "pre" })).toBeTruthy();
  });
});
