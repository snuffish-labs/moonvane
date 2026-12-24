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
  const timeline = {
    pauseAnimations: vi.fn(),
    unpauseAnimations: vi.fn(),
    getCurrentTime: () => 0,
    setCurrentTime: vi.fn(),
  };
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

  const starts = () => timeline.setCurrentTime.mock.calls.length;
  const has = (name: string) => expect(screen.getByRole("button", { name })).not.toBeNull();

  it("goes round until you pause it, and goes on from there", () => {
    render(show(LOOP));
    const before = animation();
    expect(before?.getAttribute("fill")).toBe("freeze");
    press("Pause");
    expect(timeline.pauseAnimations).toHaveBeenCalledOnce();
    press("Play");
    has("Pause");
    expect(starts()).toBe(1);
    expect(animation()).toBe(before);
  });

  it("plays again from its start once it has ended, or has changed", () => {
    vi.useFakeTimers();
    const { rerender } = render(show(moving()));
    act(() => vi.advanceTimersByTime(999));
    has("Pause");
    act(() => vi.advanceTimersByTime(1));
    press("Play again");
    has("Pause");
    expect(starts()).toBe(2);
    rerender(show(moving().replace('r="3"', 'r="4"')));
    expect(starts()).toBe(3);
  });

  it("stands still with reduced motion until you play it", () => {
    const { rerender } = render(show(LOOP));
    expect(animation()).not.toBeNull();
    act(() => reduce(true));
    expect(animation()).toBeNull();
    press("Play");
    expect(animation()).not.toBeNull();
    has("Pause");
    // Another drawing in its place was never played.
    rerender(show(LOOP.replace('r="3"', 'r="4"')));
    expect(animation()).toBeNull();
  });

  describe("in parts", () => {
    const PARTS = `<svg viewBox="0 0 9 9"><g on-click="toggle($ui.b)" label="Other part"/>
<g show="$ui.b"><animate attributeName="opacity" values="0;1" dur="1s" repeatCount="indefinite"/></g>
<circle r="3"><animate attributeName="cx" to="9" dur="1s"/></circle></svg>`;
    const inParts = <SurfaceRenderer dsl={surface(`state { b=false }\ndrawing alt="A dot" """\n${PARTS}\n"""`)} />;

    it("plays each part from its start, there and back, and keeps the focus", () => {
      vi.useFakeTimers();
      const { container } = render(inParts);
      act(() => vi.advanceTimersByTime(1000));
      has("Play again");
      const button = screen.getByRole("button", { name: "Other part" });
      press("Other part");
      has("Pause");
      expect(starts()).toBe(2);
      press("Other part");
      has("Pause");
      expect(starts()).toBe(3);
      expect(container.contains(button)).toBe(true);
    });

    it("shows the next part still after Pause, and when you turned motion off", () => {
      vi.useFakeTimers();
      const { container } = render(inParts);
      press("Pause");
      press("Other part");
      expect(container.querySelector("animate")).toBeNull();
      press("Play");
      expect(container.querySelector("animate")).not.toBeNull();
      act(() => reduce(true));
      press("Other part");
      expect(container.querySelector("animate")).toBeNull();
    });
  });

  it("has nothing to press when nothing moves", () => {
    render(show('<svg viewBox="0 0 9 9"/>'));
    expect(screen.queryByRole("button", { name: /Play|Pause/ })).toBeNull();
    cleanup();

    const part = `<svg viewBox="0 0 9 9"><g on-click="toggle($ui.b)" label="Other part"/>
<circle show="$ui.b" r="3"><animate attributeName="cx" to="9" dur="1s"/></circle></svg>`;
    render(<SurfaceRenderer dsl={surface(`state { b=false }\ndrawing alt="A dot" """\n${part}\n"""`)} />);
    expect(screen.queryByRole("button", { name: /Play|Pause/ })).toBeNull();
    press("Other part");
    has("Pause");
  });

  it("is drawn while Claude writes it, and stands still until it is done", () => {
    const written = `surface "s" title="S" slot=stage wait=false {\ndrawing alt="A dot" """\n${LOOP}`;
    const { container } = render(<SurfaceRenderer streaming dsl={written.slice(0, written.indexOf("</circle>"))} />);
    expect(container.querySelector("circle")).not.toBeNull();
    expect(container.querySelector("animate")).toBeNull();
    expect(screen.queryByRole("button", { name: /Play|Pause/ })).toBeNull();
  });
});

describe("a drawing with buttons", () => {
  const SHELVES = `<svg viewBox="0 0 90 30">
<g on-click='set($ui.shelf, "11")' label="Shelf 11"><rect width="20" height="20"/></g>
<g on-click='emit("moved", $ui.shelf)' label="Move it"><rect x="30" width="20" height="20"/></g>
<circle show='$ui.shelf == "11"' r="{$ui.size}"/>
<text>On shelf {$ui.shelf}</text>
</svg>`;
  const shelves = (line: string) => surface(`state { shelf="12" size=5 }\n${line}`);
  const written = shelves(`drawing alt="Shelves" """\n${SHELVES}\n"""`);

  it("changes the surface by mouse and by key, and keeps the focus", () => {
    const { container } = render(<SurfaceRenderer dsl={written} />);
    const picture = screen.getByRole("group", { name: "Shelves" });
    expect(picture.textContent).toContain("On shelf 12");
    expect(container.querySelector("circle")).toBeNull();

    const shelf = screen.getByRole("button", { name: "Shelf 11" });
    expect(shelf.tabIndex).toBe(0);
    shelf.focus();
    fireEvent.keyDown(shelf, { key: "a" });
    expect(picture.textContent).toContain("On shelf 12");
    expect(fireEvent.keyDown(shelf, { key: " " })).toBe(false);
    expect(picture.textContent).toContain("On shelf 11");
    expect(container.querySelector("circle")?.getAttribute("r")).toBe("5");
    expect(document.activeElement).toBe(shelf);
  });

  it("leaves the surface's own keys alone, and keeps its own from the surface", () => {
    const onReply = vi.fn();
    const asks = `surface "s" title="S" slot=stage wait=true {
state { shelf="12" size=5 }
drawing alt="Shelves" """\n${SHELVES}\n"""
option "a" title="A" recommended=true
option "b" title="B"
}`;
    render(<SurfaceRenderer dsl={asks} onReply={onReply} />);
    const shelf = screen.getByRole("button", { name: "Shelf 11" });
    const picture = screen.getByRole("group", { name: "Shelves" });
    expect(fireEvent.keyDown(shelf, { key: " ", repeat: true })).toBe(false);
    fireEvent.keyDown(shelf, { key: "Enter", ctrlKey: true });
    expect(picture.textContent).toContain("On shelf 12");
    expect(onReply).toHaveBeenCalledOnce();
    fireEvent.keyDown(shelf, { key: "Enter" });
    expect(picture.textContent).toContain("On shelf 11");
    expect(onReply).toHaveBeenCalledOnce();
  });

  it("tells Claude, with what the surface holds", () => {
    const onAction = vi.fn();
    render(<SurfaceRenderer dsl={written} onAction={onAction} />);
    const move = screen.getByRole("button", { name: "Move it" });
    fireEvent.click(move);
    fireEvent.click(move);
    expect(onAction).toHaveBeenCalledOnce();
    expect(onAction).toHaveBeenCalledWith("moved", "12", { shelf: "12", size: 5 });
  });

  it("takes a comment beside its buttons", () => {
    const onReply = vi.fn();
    const asks = `surface "s" title="S" wait=true {\nstate { shelf="12" size=5 }\ndrawing id="hall" alt="Shelves" """\n${SHELVES}\n"""\n}`;
    render(<SurfaceRenderer dsl={asks} onReply={onReply} />);
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Comment on hall" }));
    fireEvent.change(screen.getByLabelText("Comment note for hall"), { target: { value: "Add shelf 13" } });
    fireEvent.click(screen.getByRole("button", { name: /Send/ }));
    expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "hall", note: "Add shelf 13" }]);
  });

  it("still follows its buttons in a finished session, and tells Claude nothing", () => {
    const onAction = vi.fn();
    render(<SurfaceRenderer dsl={written} onAction={onAction} readOnly />);
    fireEvent.click(screen.getByRole("button", { name: "Shelf 11" }));
    expect(screen.getByRole("group", { name: "Shelves" }).textContent).toContain("On shelf 11");
    fireEvent.click(screen.getByRole("button", { name: "Move it" }));
    expect(onAction).not.toHaveBeenCalled();
  });

  it("has no buttons when it comes from `$data`, which others can write", () => {
    render(<SurfaceRenderer dsl={shelves('drawing value=$data.p alt="Shelves"')} data={{ p: SHELVES }} />);
    expect(screen.getByRole("img", { name: "Shelves" })).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Shelf 11" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Left out of this drawing");
  });
});
