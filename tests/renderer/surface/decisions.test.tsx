// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

const OPTIONS = `
  recommend "canary" confidence=medium why="Finds a bad release early." cost="An hour longer."
  options mixable=true {
    option "canary" title="Canary" recommended=true pros=["Small blast radius"] cons=["Slower to finish"] {
      part "steps" { text "10%, then everyone." }
    }
    option "bluegreen" title="Blue/green" {
      part "steps" { text "All at once." }
    }
  }
  matrix criteria=["Clarity", "Effort"] scale=5 scores=$data.scores
`;

const draw = (body: string, props = {}) => {
  const onReply = vi.fn();
  render(
    <SurfaceRenderer
      dsl={`surface "d" title="D" wait=true {\n${body}\n}`}
      data={{ scores: { canary: [4] } }}
      onReply={onReply}
      {...props}
    />,
  );
  return onReply;
};
const dotsOf = (el: Element | null | undefined) =>
  [...(el?.querySelectorAll(".kd-surf-dots > span") ?? [])].map((dot) => dot.hasAttribute("data-on"));

describe("a surface's recommendation", () => {
  it("names the option by its title, in the banner and in the footer", () => {
    draw(OPTIONS);
    const banner = screen.getByRole("complementary", { name: "Recommendation" });
    expect(within(banner).getByText("Claude recommends Canary")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Accept Canary↵" })).toBeTruthy();
  });

  it("falls back to the name it was given when no option has it", () => {
    draw('recommend "ship it" confidence=low why="Ready."');
    expect(screen.getByText("Claude recommends ship it")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Accept ship it↵" })).toBeTruthy();
  });

  it.each([
    ["low", [true, false, false]],
    ["medium", [true, true, false]],
    ["high", [true, true, true]],
  ])("draws %s confidence and risk as dots beside the words", (level, dots) => {
    draw(`recommend "a" confidence=${level} why="W"\napproval tool="Bash" risk=${level} {\ntext "T"\n}`);
    expect(dotsOf(screen.getByText(`${level} confidence`))).toEqual(dots);
    expect(dotsOf(screen.getByText(`${level} risk`))).toEqual(dots);
  });
});

describe("a surface's options", () => {
  it("says which lines are for and which against, without their colour or sign", () => {
    draw(OPTIONS);
    expect(screen.getAllByRole("listitem").map((line) => line.textContent)).toEqual([
      "Pro: Small blast radius",
      "Con: Slower to finish",
    ]);
  });

  it("picks with a number key and sends with ⌘↵, and with ↵ sends the recommended one", () => {
    const onReply = draw(OPTIONS);
    const surface = screen.getByRole("region", { name: "D" });
    fireEvent.keyDown(surface, { key: "2" });
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /Blue\/green/ }).checked).toBe(true);
    fireEvent.keyDown(surface, { key: "Enter", metaKey: true });
    fireEvent.keyDown(surface, { key: "Enter" });
    expect(onReply.mock.calls.map(([reply]) => reply.pick)).toEqual([["bluegreen"], ["canary"]]);
  });

  it("keeps its pick when the same surface is drawn twice and the other is picked too", () => {
    draw(OPTIONS);
    draw(OPTIONS);
    const radios = screen.getAllByRole<HTMLInputElement>("radio", { name: /Blue\/green/ });
    for (const radio of radios) fireEvent.click(radio);
    expect(radios.map((radio) => radio.checked)).toEqual([true, true]);
  });

  it("says by its title which option the combined one starts from", () => {
    draw(OPTIONS);
    fireEvent.click(screen.getByRole("button", { name: "Show combined" }));
    expect(within(screen.getByRole("region", { name: "Combined preview" })).getByText("on Canary")).toBeTruthy();
  });
});

describe("a surface's scores", () => {
  const cell = (name: string) => screen.getByRole("combobox", { name }).closest("td");

  it("shows a score as dots and a number, and what Claude gave once the user changed it", () => {
    draw(OPTIONS);
    const name = "Score Canary on Clarity";
    expect(dotsOf(cell(name))).toEqual([true, true, true, true, false]);
    expect(within(screen.getByRole("table")).queryByText(/^was/)).toBeNull();

    fireEvent.change(screen.getByRole("combobox", { name }), { target: { value: "2" } });
    expect(dotsOf(cell(name))).toEqual([true, true, false, false, false]);
    expect(screen.getByText("was 4")).toBeTruthy();

    fireEvent.change(screen.getByRole("combobox", { name }), { target: { value: "4" } });
    expect(screen.queryByText("was 4")).toBeNull();
  });

  it("has no earlier score to show where Claude gave none", () => {
    draw(OPTIONS);
    fireEvent.change(screen.getByRole("combobox", { name: "Score Canary on Effort" }), { target: { value: "3" } });
    expect(screen.queryByText(/^was/)).toBeNull();
  });

  it("keeps a number typed on a score from picking an option", () => {
    draw(OPTIONS);
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Score Canary on Clarity" }), { key: "2" });
    expect(screen.getByRole<HTMLInputElement>("radio", { name: /Blue\/green/ }).checked).toBe(false);
  });
});
