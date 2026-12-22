// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

it("says that nothing arrived yet, and why a surface can't be drawn", () => {
  const { rerender } = render(<SurfaceRenderer dsl="" streaming />);
  expect(screen.getByRole("status").textContent).toBe("Claude is drawing this");
  rerender(<SurfaceRenderer dsl='card title="Alone"' />);
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByRole("alert").textContent).toBe(
    "Can't draw this surface. 1:1 — Root node must be 'surface', found 'card'",
  );
});

it("draws the rest of a surface that has a mistake in it", () => {
  render(<SurfaceRenderer dsl={'surface "m" title="M" wait=false {\n text "Still here"\n nonsense "x"\n}'} />);
  expect(screen.getByRole("alert").textContent).toMatch(/^This surface has mistakes\. 3:\d+ — Unknown primitive/);
  expect(screen.getByText("Still here")).toBeTruthy();
});

it("leads what has nothing to show with an icon that says what it is", () => {
  const { container } = render(
    <SurfaceRenderer
      data={{ none: [], rows: [{ Suite: "orders" }] }}
      dsl={`surface "e" title="E" wait=false {
        state { find="web" }
        table from=$data.none empty="No suites"
        table from=$data.rows filter=$ui.find empty="No match"
        list empty="No questions" {
        }
        each in=$data.none empty="No runs" {
          text $item
        }
        chart from=$data.none label="Builds"
        sparkline values=$data.none label="Jobs"
      }`}
    />,
  );
  const drawn = [...container.querySelectorAll(".kd-surf-empty")].map((el) => [
    el.textContent,
    /lucide-([a-z-]+)/.exec(el.querySelector("svg")?.getAttribute("class") ?? "")?.[1],
  ]);
  expect(drawn).toEqual([
    ["No suites", "list"],
    ["No match", "search"],
    ["No questions", "circle"],
    ["No runs", "circle"],
    ["Builds: no data", "chart-column"],
    ["Jobs: no data", "chart-column"],
  ]);
});

it("lets a long path break after each folder, and keeps the dots that start one with what follows", () => {
  const { container } = render(
    <SurfaceRenderer dsl={'surface "p" title="P" wait=false { list { row title="../src/orders/outbox.ts" } }'} />,
  );
  expect(container.querySelector(".kd-surf-path")?.innerHTML).toBe("../src/<wbr>orders/<wbr>outbox.ts");
});

it("keeps a table's first column at the left when it holds numbers", () => {
  const { container } = render(
    <SurfaceRenderer
      dsl={'surface "t" title="T" wait=false { table from=$data.stages }'}
      data={{ stages: [{ stage: "10%", hours: 1 }] }}
    />,
  );
  expect([...container.querySelectorAll("tbody [data-kind]")].map((cell) => cell.getAttribute("data-kind"))).toEqual([
    "text",
    "number",
  ]);
});
