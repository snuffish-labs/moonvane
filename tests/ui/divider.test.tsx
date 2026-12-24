// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Divider } from "../../src/ui/components/Divider.js";

afterEach(cleanup);

function divider(over: Partial<Parameters<typeof Divider>[0]> = {}) {
  const onResize = vi.fn();
  const onReset = vi.fn();
  render(
    <Divider
      className="here"
      what="list"
      dir="row"
      value={300}
      min={220}
      max={480}
      step={16}
      onResize={onResize}
      onReset={onReset}
      {...over}
    />,
  );
  const el = screen.getByRole("separator", { name: /^Resize list/ });
  // jsdom has no pointer capture.
  el.setPointerCapture = vi.fn();
  return { el, onResize, onReset };
}

describe("a divider", () => {
  it("says its place and range, and moves a step with the arrow keys along it", () => {
    const { el, onResize } = divider();
    expect(["now", "min", "max"].map((k) => el.getAttribute(`aria-value${k}`))).toEqual(["300", "220", "480"]);
    fireEvent.keyDown(el, { key: "ArrowRight" });
    fireEvent.keyDown(el, { key: "ArrowLeft" });
    fireEvent.keyDown(el, { key: "ArrowDown" });
    expect(onResize.mock.calls).toEqual([
      [316, true],
      [284, true],
    ]);
  });

  it("follows the pointer from where it took hold, inside its range, and ends where it is let go", () => {
    const { el, onResize } = divider();
    fireEvent.pointerMove(el, { clientX: 500 });
    expect(onResize).not.toHaveBeenCalled();
    fireEvent.pointerDown(el, { clientX: 503 });
    fireEvent.pointerMove(el, { clientX: 543 });
    fireEvent.pointerMove(el, { clientX: 5000 });
    fireEvent.pointerUp(el, { clientX: 5000 });
    fireEvent(el, new Event("lostpointercapture", { bubbles: true }));
    fireEvent.pointerMove(el, { clientX: 520 });
    expect(onResize.mock.calls).toEqual([
      [340, false],
      [480, false],
      [480, true],
    ]);
  });

  it("ends a drag the browser cancels where it was last drawn", () => {
    const { el, onResize } = divider();
    fireEvent.pointerDown(el, { clientX: 500 });
    fireEvent.pointerMove(el, { clientX: 520 });
    fireEvent(el, new Event("lostpointercapture", { bubbles: true }));
    expect(onResize).toHaveBeenLastCalledWith(320, true);
  });

  it("grows a panel after it when it moves back", () => {
    const { el, onResize } = divider({ side: "after", dir: "col" });
    fireEvent.keyDown(el, { key: "ArrowUp" });
    expect(onResize).toHaveBeenLastCalledWith(316, true);
    fireEvent.pointerDown(el, { clientY: 500 });
    fireEvent.pointerMove(el, { clientY: 460 });
    expect(onResize).toHaveBeenLastCalledWith(340, false);
  });

  it("resets on a double-click, moves nothing on a click, and takes only the main button", () => {
    const { el, onResize, onReset } = divider();
    fireEvent.pointerDown(el, { clientX: 500 });
    fireEvent.pointerMove(el, { clientX: 500 });
    fireEvent.pointerUp(el, { clientX: 500 });
    fireEvent.pointerDown(el, { clientX: 500, button: 2 });
    fireEvent.pointerMove(el, { clientX: 540 });
    fireEvent.doubleClick(el);
    expect(onResize).not.toHaveBeenCalled();
    expect(onReset).toHaveBeenCalledOnce();
  });

  it("snaps to a smaller size past halfway there, and an arrow key goes all the way there and back", () => {
    const { el, onResize } = divider({ snap: 60 });
    expect(el.getAttribute("aria-valuemin")).toBe("60");
    fireEvent.pointerDown(el, { clientX: 300 });
    for (const clientX of [141, 139, 20, 180]) fireEvent.pointerMove(el, { clientX });
    fireEvent.pointerUp(el, { clientX: 180 });
    expect(onResize.mock.calls.map(([size]) => size)).toEqual([220, 60, 60, 220, 220]);
    cleanup();
    for (const [value, key, size] of [
      [220, "ArrowLeft", 60],
      [60, "ArrowRight", 220],
      [60, "ArrowLeft", 60],
      [236, "ArrowLeft", 220],
    ] as const) {
      const { el, onResize } = divider({ snap: 60, value });
      fireEvent.keyDown(el, { key });
      expect(onResize).toHaveBeenCalledWith(size, true);
      cleanup();
    }
  });

  it("moves nothing while its layout has no size", () => {
    const { el, onResize } = divider({ unit: () => 0 });
    fireEvent.pointerDown(el, { clientX: 500 });
    fireEvent.pointerMove(el, { clientX: 540 });
    fireEvent.pointerUp(el, { clientX: 540 });
    expect(onResize).not.toHaveBeenCalled();
  });
});
