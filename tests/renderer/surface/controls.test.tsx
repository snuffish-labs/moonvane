// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

const draw = (body: string, data = {}) =>
  render(<SurfaceRenderer dsl={`surface "c" title="C" wait=false {\n${body}\n}`} data={data} />).container;

describe("surface controls", () => {
  it("moves through tabs with the arrows, Home and End, and leaves one stop for Tab", () => {
    const container = draw(`
      state { show="All" }
      tabs bind=$ui.show items=["All", "Waiting", "Done"]
      text id="echo" value=$ui.show
    `);
    const echo = () => container.querySelector('[data-node-id="echo"]')?.textContent;
    const stops = () => screen.getAllByRole("tab").filter((tab) => tab.tabIndex === 0);
    expect(stops().map((tab) => tab.textContent)).toEqual(["All"]);
    screen.getByRole("tab", { name: "All" }).focus();
    for (const [key, shown] of [
      ["ArrowRight", "Waiting"],
      ["End", "Done"],
      ["ArrowRight", "All"],
      ["ArrowLeft", "Done"],
      ["Home", "All"],
    ] as const) {
      fireEvent.keyDown(document.activeElement ?? document.body, { key });
      expect(echo(), key).toBe(shown);
      expect(document.activeElement?.textContent).toBe(shown);
      expect(stops()).toEqual([document.activeElement]);
    }
  });

  it("keeps every tab in reach of Tab when none is shown", () => {
    draw('state { show="Gone" }\ntabs bind=$ui.show items=["All", "Done"]');
    expect(screen.getAllByRole("tab").map((tab) => tab.tabIndex)).toEqual([0, 0]);
  });

  it("starts a field that filters with a magnifier, but not another field, nor one in a mockup", () => {
    const container = draw(`
      input bind=$ui.a label="Filter suites"
      input bind=$ui.b label="Findings"
      frame {
        input bind=$ui.c label="Search"
      }
    `);
    const fields = [...container.querySelectorAll("label")];
    expect(fields.map((field) => field.querySelector("svg") !== null)).toEqual([true, false, false]);
  });
});

describe("surface progress", () => {
  const steps = (value: number, max: number) => {
    const bar = draw("progress value=$data.value max=$data.max", { value, max }).querySelector("progress");
    cleanup();
    return bar?.getAttribute("data-steps");
  };

  it("draws up to 12 whole steps as steps, and more, or a part of one, as a bar", () => {
    expect(steps(3, 12)).toBe("12");
    expect(steps(3, 13)).toBeNull();
    expect(steps(2.5, 8)).toBeNull();
    expect(steps(2, 7.5)).toBeNull();
  });

  it("says its label and value to a screen reader", () => {
    draw('progress value=3 max=8 label="Endpoints moved"');
    const bar = screen.getByRole<HTMLProgressElement>("progressbar", { name: "Endpoints moved" });
    expect([bar.value, bar.max, bar.getAttribute("aria-valuetext")]).toEqual([3, 8, "3 of 8"]);
  });

  it("marks a finished one with a check, which a mockup leaves out", () => {
    const container = draw(`
      progress value=7 max=8 label="Short"
      progress value=8 max=8 label="Full"
      frame {
        progress value=8 max=8 label="Drawn"
      }
    `);
    const heads = [...container.querySelectorAll(".kd-surf-progress-head")];
    expect(heads.map((head) => head.querySelector("svg") !== null)).toEqual([false, true, false]);
  });
});
