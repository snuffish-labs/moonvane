// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";
import type { MoonVaneBridge } from "../../../src/shared/ipc.js";

const DARK = "(prefers-color-scheme: dark)";
const queries = new Map<string, EventTarget & { matches: boolean }>();
/** Main saying that a drawing ended. */
let ends: Parameters<MoonVaneBridge["onDrawingEnded"]>[0] = () => {};
beforeEach(() => {
  const bridge: Pick<MoonVaneBridge, "onDrawingEnded"> = {
    onDrawingEnded: (fn) => {
      ends = fn;
      return () => {};
    },
  };
  vi.stubGlobal("moonvane", bridge);
  queries.clear();
  vi.stubGlobal("matchMedia", (query: string) => {
    const at = queries.get(query) ?? Object.assign(new EventTarget(), { matches: false });
    queries.set(query, at);
    return at;
  });
});
afterEach(cleanup);

const surface = (body: string) =>
  `surface "s" title="S" slot=stage wait=false {\nsandbox label="A simulation" """\n${body}\n"""\n}`;
const frame = () => screen.getByTitle<HTMLIFrameElement>("A simulation");
const pageOf = () => new URL(frame().src).searchParams.get("page") ?? "";
const says = (data: unknown, source: Window | null = frame().contentWindow) =>
  act(() => window.dispatchEvent(new MessageEvent("message", { data, source })));

describe("a drawing with code", () => {
  it("runs in a frame that may run scripts and nothing else, at an address of its own", () => {
    render(<SurfaceRenderer dsl={surface("<b>50 % & more</b>")} />);
    expect(screen.getByRole("figure", { name: "A simulation" }).contains(frame())).toBe(true);
    expect(frame().getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame().src).toMatch(/^drawing:\/\/d-[a-f\d-]+\/\?page=/);
    expect(pageOf()).toContain("<b>50 % & more</b>");
  });

  it("is as tall as its page says, between a least and a most, and hears only its own page", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    says({ height: 321.2 });
    expect(frame().style.height).toBe("322px");
    says({ height: 500 }, window);
    says({ height: "500" });
    says({ height: Number.NaN });
    says(null);
    expect(frame().style.height).toBe("322px");
    says({ height: 3 });
    expect(frame().style.height).toBe("80px");
    says({ height: 1e9 });
    expect(frame().style.height).toBe("900px");
  });

  it("gets a new look without starting over, and starts over with a new page", () => {
    const { rerender } = render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    const first = frame();
    const post = vi.spyOn(first.contentWindow as Window, "postMessage").mockReturnValue();
    act(() => void matchMedia(DARK).dispatchEvent(new Event("change")));
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]?.[0]).toMatchObject({ reducedMotion: false });
    fireEvent.focus(window);
    expect(post).toHaveBeenCalledTimes(2);
    expect(frame()).toBe(first);

    rerender(<SurfaceRenderer dsl={surface("<p>Bye</p>")} />);
    expect(frame()).not.toBe(first);
    expect(pageOf()).toContain("<p>Bye</p>");
  });

  it("lets the keyboard go when its page says Esc was pressed", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    // jsdom keeps the focus on a frame that is blurred.
    const blur = vi.spyOn(frame(), "blur");
    says({ leave: true }, window);
    expect(blur).not.toHaveBeenCalled();
    says({ leave: true });
    expect(blur).toHaveBeenCalledOnce();
  });

  it("says why it was ended, and starts again as a new one", () => {
    render(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    const { host } = new URL(frame().src);
    act(() => ends("d-another", "busy"));
    expect(frame()).not.toBeNull();
    act(() => ends(host, "busy"));
    expect(screen.queryByTitle("A simulation")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(
      "MoonVane stopped this drawing: it kept the processor busy for 10 seconds.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Start again" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(new URL(frame().src).host).not.toBe(host);
  });

  it("waits until Claude has written it", () => {
    const { rerender } = render(<SurfaceRenderer streaming dsl={surface("<p>Hi</p>").slice(0, -8)} />);
    expect(screen.queryByTitle("A simulation")).toBeNull();
    expect(screen.getByText("Drawing…")).not.toBeNull();
    rerender(<SurfaceRenderer dsl={surface("<p>Hi</p>")} />);
    expect(pageOf()).toContain("<p>Hi</p>");
  });
});
