// @vitest-environment jsdom
import type { JsonObject } from "@moonvane/dsl";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: false }));
});
afterEach(cleanup);

const surface = (children: string) => `surface "s" title="S" slot=stage wait=false {\n${children}\n}`;
const CRATE = `<svg viewBox="0 0 200 100" stroke="line-control">
<defs><marker id="tip"><path d="M0 0L4 2"/></marker><linearGradient id="fade"><stop offset="0" stop-color="accent"/></linearGradient></defs>
<g id="crate"><title>A crate</title><rect width="40" height="30" fill="series-2" stroke-width="2"/></g>
<use href="#crate" x="60"/>
<path d="M50 15L60 15" fill="none" marker-end="url(#tip)"/>
<rect fill="url(#fade)" width="9" height="9"/>
<text x="4" y="50" font-family="mono">SKU 4711</text>
</svg>`;
const drawing = (props = 'label="A crate"') =>
  `drawing ${props} alt="Two crates, one after the other" """\n${CRATE}\n"""`;

describe("a drawing on a surface", () => {
  it("is a picture with a title, and says what it shows", () => {
    render(<SurfaceRenderer dsl={surface(drawing())} />);
    expect(screen.getByRole("figure", { name: "A crate" }).textContent).toContain("SKU 4711");
    const picture = screen.getByRole("img", { name: "Two crates, one after the other" });
    expect(picture.style.maxWidth).toBe("300px");
    expect(picture.style.stroke).toBe("var(--line-control)");
  });

  it("takes its colours and fonts from the theme", () => {
    const { container } = render(<SurfaceRenderer dsl={surface(drawing())} />);
    const crate = container.querySelector<SVGElement>("g > rect");
    expect(crate?.style.fill).toBe("var(--series-2)");
    expect(crate?.getAttribute("stroke-width")).toBe("2");
    expect(container.querySelector<SVGElement>("stop")?.style.stopColor).toBe("var(--accent)");
    expect(container.querySelector<SVGElement>("svg text")?.style.fontFamily).toBe("var(--font-mono)");
    expect(container.querySelector<SVGElement>("path[marker-end]")?.style.fill).toBe("none");
  });

  it("keeps its ids apart from another drawing's and the page's", () => {
    const { container } = render(<SurfaceRenderer dsl={surface(`${drawing()}\n${drawing('label="The other"')}`)} />);
    const ids = [...container.querySelectorAll("figure [id]")].map((el) => el.id);
    expect(ids).toHaveLength(6);
    expect(new Set(ids).size).toBe(6);
    for (const figure of container.querySelectorAll("figure")) {
      const own = (what: string) => figure.querySelector(what)?.id;
      expect(figure.querySelector("use")?.getAttribute("href")).toBe(`#${own("g")}`);
      expect(figure.querySelector("path[marker-end]")?.getAttribute("marker-end")).toBe(`url(#${own("marker")})`);
      const painted = figure.querySelector<SVGElement>('rect[width="9"]')?.style.fill.replaceAll('"', "");
      expect(painted).toBe(`url(#${own("linearGradient")})`);
      expect(own("g")).toMatch(/^\w+-crate$/);
    }
  });

  it("leaves the window's title alone when a part has one", () => {
    document.title = "MoonVane";
    const { container } = render(<SurfaceRenderer dsl={surface(drawing())} />);
    expect(document.title).toBe("MoonVane");
    expect(container.querySelector("g > title")?.textContent).toBe("A crate");
  });

  it("draws what `$data` holds, and says why when that can't be drawn", () => {
    const show = (data: JsonObject) => (
      <SurfaceRenderer dsl={surface("drawing value=$data.picture alt=$data.what")} data={data} />
    );
    const { rerender } = render(show({ picture: '<svg viewBox="0 0 9 9"><circle r="3"/></svg>', what: "A dot" }));
    expect(screen.getByRole("img", { name: "A dot" }).querySelector("circle")).not.toBeNull();

    rerender(show({ picture: '<svg viewBox="0 0 9 9">\n<script>alert(1)</script></svg>', what: "A dot" }));
    expect(screen.queryByRole("img", { name: "A dot" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/Can't draw this:.*Line 2: <script> can't be drawn/);
  });
});

describe("a drawing that moves", () => {
  // jsdom draws no SVG, so it has no timeline to stop.
  const timeline = { pauseAnimations: vi.fn(), unpauseAnimations: vi.fn(), getCurrentTime: () => 0 };
  let reduce: (matches: boolean) => void;
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(SVGSVGElement.prototype, timeline);
    const query = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal("matchMedia", () => query);
    reduce = (matches) => {
      Object.assign(query, { matches });
      query.dispatchEvent(new Event("change"));
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const moving = (repeat = "") =>
    `<svg viewBox="0 0 9 9"><circle r="3" fill="accent"><animate attributeName="cx" to="9" dur="1s" fill="freeze"${repeat}/></circle></svg>`;
  const LOOP = moving(' repeatCount="indefinite"');
  const show = (picture: string) => (
    <SurfaceRenderer dsl={surface('drawing value=$data.p alt="A dot"')} data={{ p: picture }} />
  );
  const animation = () => screen.getByRole("img", { name: "A dot" }).querySelector("animate");
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("goes round until you pause it, and goes on from there", () => {
    render(show(LOOP));
    const before = animation();
    expect(before?.getAttribute("fill")).toBe("freeze");
    press("Pause");
    expect(timeline.pauseAnimations).toHaveBeenCalledOnce();
    press("Play");
    expect(timeline.unpauseAnimations).toHaveBeenCalledTimes(2);
    expect(animation()).toBe(before);
  });

  it("plays again from its start once it has ended, or has changed", () => {
    vi.useFakeTimers();
    const { rerender } = render(show(moving()));
    const before = animation();
    act(() => vi.advanceTimersByTime(999));
    expect(screen.getByRole("button", { name: "Pause" })).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(animation()).toBe(before);
    press("Play again");
    expect(screen.getByRole("button", { name: "Pause" })).not.toBeNull();
    const after = animation();
    expect(after).not.toBe(before);
    rerender(show(moving().replace('r="3"', 'r="4"')));
    expect(animation()).not.toBe(after);
  });

  it("stands still with reduced motion until you play it", () => {
    const { rerender } = render(show(LOOP));
    expect(animation()).not.toBeNull();
    act(() => reduce(true));
    expect(animation()).toBeNull();
    press("Play");
    expect(animation()).not.toBeNull();
    expect(screen.getByRole("button", { name: "Pause" })).not.toBeNull();
    // Another drawing in its place was never played.
    rerender(show(LOOP.replace('r="3"', 'r="4"')));
    expect(animation()).toBeNull();
  });

  it("has nothing to press when nothing moves", () => {
    render(show('<svg viewBox="0 0 9 9"/>'));
    expect(screen.queryByRole("button", { name: /Play|Pause/ })).toBeNull();
  });

  it("is drawn while Claude writes it, and stands still until it is done", () => {
    const written = `surface "s" title="S" slot=stage wait=false {\ndrawing alt="A dot" """\n${LOOP}`;
    const { container } = render(<SurfaceRenderer streaming dsl={written.slice(0, written.indexOf("</circle>"))} />);
    expect(container.querySelector("circle")).not.toBeNull();
    expect(container.querySelector("animate")).toBeNull();
    expect(screen.queryByRole("button", { name: /Play|Pause/ })).toBeNull();
  });
});
