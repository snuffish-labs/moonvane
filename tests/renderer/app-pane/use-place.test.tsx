// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fitted, usePlace } from "../../../src/renderer/app-pane/use-place.js";
import type { AppScreen } from "../../../src/renderer/session/app-tab.js";

const place = vi.fn(async (_session: string, _at: unknown) => undefined);
const picture = vi.fn(async (_session: string): Promise<string | null> => "data:image/png;base64,AAAA");
const onError = vi.fn();
let box = new DOMRect(600, 100, 400, 500);
/** What lies over the place. */
let over: Element | null = null;
let resized: () => void = () => undefined;

beforeEach(() => {
  box = new DOMRect(600, 100, 400, 500);
  over = null;
  vi.stubGlobal("moonvane", { app: { place, picture } });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(fn: () => void) {
        resized = fn;
      }
      observe() {}
      disconnect() {}
    },
  );
  document.elementFromPoint = () => over;
  Element.prototype.getBoundingClientRect = () => box;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function Place({ screen }: { screen: AppScreen }) {
  const ref = useRef<HTMLDivElement>(null);
  const taken = usePlace(ref, "s1", screen, onError);
  return <div ref={ref}>{taken && <img src={taken} alt="" />}</div>;
}
const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
const last = () => place.mock.lastCall?.[1];

it("puts the page over its place, again only when that moves", async () => {
  render(<Place screen={null} />);
  expect(last()).toEqual({ x: 600, y: 100, width: 400, height: 500, screen: null });
  resized();
  await frame();
  expect(place).toHaveBeenCalledTimes(1);
  box = new DOMRect(500, 100, 500, 500);
  resized();
  await frame();
  expect(last()).toMatchObject({ x: 500, width: 500 });
});

it("takes the page away under a menu, with a picture in its place, and brings it back", async () => {
  const { container } = render(<Place screen={null} />);
  over = document.createElement("menu");
  document.body.append(over);
  await frame();
  await frame();
  expect(container.querySelector("img")?.src).toBe("data:image/png;base64,AAAA");
  expect(last()).toBeNull();
  over.remove();
  over = null;
  await frame();
  expect(last()).toMatchObject({ x: 600 });
  // It would show around a page that has got smaller.
  expect(container.querySelector("img")).toBeNull();
});

it("clears the way for a menu also when it gets no picture", async () => {
  picture.mockRejectedValueOnce(new Error("The page is gone"));
  render(<Place screen={null} />);
  over = document.body.appendChild(document.createElement("menu"));
  await frame();
  await frame();
  expect(last()).toBeNull();
  expect(onError).toHaveBeenCalledWith(new Error("The page is gone"));
  over.remove();
});

it("takes the page out of sight when its place is hidden or gone", async () => {
  const { unmount } = render(<Place screen={null} />);
  box = new DOMRect(0, 0, 0, 0);
  resized();
  await frame();
  expect(last()).toBeNull();
  box = new DOMRect(600, 100, 400, 500);
  resized();
  await frame();
  expect(last()).not.toBeNull();
  unmount();
  expect(last()).toBeNull();
});

it("keeps a screen's shape, in the middle and never larger than it is", () => {
  const at = { x: 600, y: 100, width: 500, height: 422 };
  expect(fitted(at, { width: 390, height: 844 })).toEqual({ x: 753, y: 100, width: 195, height: 422 });
  expect(fitted({ ...at, height: 900 }, { width: 390, height: 844 })).toMatchObject({
    x: 655,
    width: 390,
    height: 844,
  });
});
