// @vitest-environment jsdom
import { type Flowchart, parseFlowchart } from "@moonvane/dsl";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fitFlowchart, layoutFlowchart } from "../../../src/renderer/surface/flow-layout.js";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

function chartOf(src: string): Flowchart {
  const parsed = parseFlowchart(src);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.chart;
}

describe("fitFlowchart", () => {
  const steps = chartOf("flowchart LR\na[One step] --> b[Another step] --> c[The last step]");
  const across = layoutFlowchart(steps).width;

  it("runs a sideways diagram down only once it doesn't fit", () => {
    expect(fitFlowchart(steps, across)).toMatchObject({ sideways: true, layout: { width: across } });
    const down = fitFlowchart(steps, across - 1);
    expect(down.sideways).toBe(false);
    expect(down.layout.width).toBeLessThan(across);
    const [a, b, c] = down.layout.nodes.map((n) => n.y);
    expect([a, b, c]).toEqual([a, b, c].sort((x = 0, y = 0) => x - y));
  });

  it("starts one that runs right to left at the top", () => {
    const { layout } = fitFlowchart({ ...steps, direction: "RL" }, 100);
    expect(layout.nodes[0]?.y).toBeLessThan(layout.nodes[2]?.y ?? 0);
  });

  it("leaves one sideways that would only get wider", () => {
    const fan = chartOf("flowchart LR\na[Start] --> b[First] & c[Second] & d[Third] & e[Fourth] & f[Fifth]");
    expect(fitFlowchart(fan, 100).sideways).toBe(true);
  });

  it("leaves one that runs up or down, and any while the room isn't known", () => {
    expect(fitFlowchart({ ...steps, direction: "BT" }, 10).layout).toEqual(
      layoutFlowchart({ ...steps, direction: "BT" }),
    );
    expect(fitFlowchart(steps, 0).sideways).toBe(true);
  });
});

afterEach(cleanup);

describe("diagram", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("turns as its tile gets narrower, and back", () => {
    let resized = () => {};
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(seen: () => void) {
          resized = seen;
        }
        observe() {}
        disconnect() {}
      },
    );
    const width = vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(900);
    render(
      <SurfaceRenderer
        dsl={'surface "s" title="S" { diagram label="Flow" """\nflowchart LR\na[One] --> b[Two]\n""" }'}
      />,
    );
    const tops = () =>
      ["One", "Two"].map(
        (name) =>
          within(screen.getByRole("figure", { name: "Flow" })).getByText(name, { selector: "span" }).parentElement
            ?.style.top,
      );
    expect(new Set(tops()).size).toBe(1);
    width.mockReturnValue(100);
    act(() => resized());
    expect(new Set(tops()).size).toBe(2);
    width.mockReturnValue(900);
    act(() => resized());
    expect(new Set(tops()).size).toBe(1);
  });

  it("keeps its title when it can't be drawn", () => {
    render(
      <SurfaceRenderer
        dsl={'surface "s" title="S" { diagram value=$data.flow label="Flow" }'}
        data={{ flow: "flowchart TD\nsubgraph One" }}
      />,
    );
    expect(screen.getByText("Flow")).toBeTruthy();
  });
});

describe("sparkline", () => {
  const draw = (values: number[], kind: string) =>
    render(
      <SurfaceRenderer
        dsl={`surface "s" title="S" { sparkline values=$data.values label="Jobs" kind=${kind} }`}
        data={{ values }}
      />,
    ).container;

  it("reads out its latest value and its range, and marks the latest bar", () => {
    const drawn = draw([18, 24, 38, 22], "bar");
    expect(drawn.querySelector(".kd-surf-sparkline-head")?.textContent).toBe("Jobs22 18 to 38");
    const bars = [...drawn.querySelectorAll(".kd-surf-sparkline-bar")];
    expect(bars.map((bar) => bar.hasAttribute("data-latest"))).toEqual([false, false, false, true]);
  });

  it("shows one value as a dot, with no area under it", () => {
    const drawn = draw([18], "line");
    expect(drawn.querySelectorAll(".kd-surf-sparkline-latest")).toHaveLength(1);
    expect(drawn.querySelector(".kd-surf-sparkline-area")).toBeNull();
  });
});

describe("chart", () => {
  it("keeps its data in columns at any width", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={'surface "s" title="S" { chart from=$data.rows x="day" y="n" label="Builds" }'}
        data={{ rows: [{ day: "Mon", n: 4 }] }}
      />,
    );
    const table = container.querySelector(".kd-surf-chart .kd-surf-table-wrap");
    expect(table?.getAttribute("data-small")).toBe("true");
    expect(table?.textContent).toBe("daynMon4");
  });
});
