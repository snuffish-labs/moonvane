// @vitest-environment jsdom
import type { JsonObject } from "@moonvane/dsl";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { axisTicks, tickLabels } from "../../../src/renderer/surface/ChartNode.js";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

function renderChart(props: string, data: JsonObject) {
  render(
    <SurfaceRenderer dsl={`surface "s" title="S" { chart label="Builds" from=$data.rows ${props} }`} data={data} />,
  );
}

const chart = () => screen.getByRole("figure", { name: "Builds" });
const tableText = () =>
  within(chart())
    .getAllByRole("row", { hidden: true })
    .map((row) => [...row.children].map((cell) => cell.textContent));

describe("axisTicks", () => {
  it("covers every value with clean steps", () => {
    expect(axisTicks([212, 281, 148], false)).toEqual([100, 150, 200, 250, 300]);
    expect(axisTicks([0.1, 0.3], true)).toEqual([0, 0.1, 0.2, 0.3]);
  });

  it("starts at zero for marks that grow from a baseline, below zero too", () => {
    expect(axisTicks([42, 57], true)[0]).toBe(0);
    expect(axisTicks([-30, -10], true)).toEqual([-30, -20, -10, 0]);
  });

  it("gives a flat or all-zero series an axis with a height", () => {
    for (const values of [[5, 5], [0]]) {
      const ticks = axisTicks(values, false);
      expect(ticks.at(-1)).toBeGreaterThan(ticks[0] ?? 0);
    }
  });
});

describe("tickLabels", () => {
  it("shortens large numbers only while the labels stay apart", () => {
    expect(tickLabels([0, 10_000, 20_000])).toEqual(["0", "10K", "20K"]);
    expect(tickLabels([10_000, 10_500, 11_000])).toEqual(["10,000", "10,500", "11,000"]);
  });

  it("keeps small steps and close large numbers apart", () => {
    expect(tickLabels(axisTicks([0.0001, 0.0004], true))).toEqual(["0", "0.0001", "0.0002", "0.0003", "0.0004"]);
    const close = axisTicks([1734700000001, 1734700000005], false);
    expect(close).toEqual([1, 2, 3, 4, 5].map((n) => 1734700000000 + n));
  });
});

describe("chart", () => {
  it("lists every number in its table and reads out the last row", () => {
    renderChart('kind=bar x="day" series=["passed", "failed"]', {
      rows: [
        { day: "Mon", passed: 42, failed: 6 },
        { day: "Tue", passed: 12_500, failed: "n/a" },
      ],
    });
    expect(tableText()).toEqual([
      ["day", "passed", "failed"],
      ["Mon", "42", "6"],
      ["Tue", "12,500", "—"],
    ]);
    expect(chart().querySelector("figcaption")?.textContent).toBe("BuildsTuepassed 12,500failed —");
  });

  it("breaks a line at a missing value instead of drawing over it", () => {
    renderChart('kind=line x="day" y="n"', { rows: [{ n: 1 }, { n: 2 }, {}, { n: 4 }, { n: 3 }] });
    expect(chart().querySelectorAll(".kd-surf-chart-line")).toHaveLength(2);
  });

  it("draws a bar below zero from the zero line down", () => {
    renderChart('y="n"', { rows: [{ n: 10 }, { n: -10 }] });
    const [up, down] = chart().querySelectorAll<HTMLElement>(".kd-surf-chart-bar");
    expect([up?.style.top, up?.style.height]).toEqual(["0%", "50%"]);
    expect([down?.style.top, down?.style.height]).toEqual(["50%", "50%"]);
  });

  it("says so when it leaves out series or rows", () => {
    const rows = Array.from({ length: 501 }, () => ({ a: 1, b: 2, c: 3, d: 4 }));
    renderChart('kind=line series=["a", "b", "c", "d"]', { rows });
    expect(screen.getByText("Shows the first 3 of 4 series and the first 500 of 501 rows.")).toBeTruthy();
  });

  it("says there is no data while the rows are empty or hold no numbers", () => {
    renderChart('y="n"', { rows: [{ n: "soon" }] });
    expect(screen.getByText("Builds: no data")).toBeTruthy();
  });
});
