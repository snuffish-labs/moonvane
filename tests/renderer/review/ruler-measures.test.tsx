// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WithRuler } from "../../../src/renderer/review/Ruler.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const file: FileDiff = {
  ...{ path: "src/a.ts", status: "added", binary: false, added: 10, removed: 0, blob: "a" },
  hunks: [
    {
      ...{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 10, section: "" },
      lines: Array.from({ length: 10 }, (_, i) => ({ kind: "add" as const, text: "", new: i + 1 })),
    },
  ],
};

it("lays nothing out as it draws, and has its band again once the browser has", () => {
  let asked = 0;
  let laidOut = () => undefined as undefined;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(told: () => void) {
        laidOut = () => act(told) as undefined;
      }
      observe() {
        asked += 1;
      }
      unobserve() {}
      disconnect() {}
    },
  );
  // Ten lines of 10px in a pane that shows the first five.
  const measured = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const line = Number((this as HTMLElement).dataset.line ?? 0);
    return line > 0 ? new DOMRect(0, (line - 1) * 10, 800, 10) : new DOMRect(0, 0, 800, 50);
  });
  const drawn = (above: string) => (
    <WithRuler file={file} notes={[]} whole={10}>
      <section className="kd-review-diffs">
        {above}
        <article className="kd-review-file" data-path={file.path}>
          <div className="kd-review-lines">
            {file.hunks[0]?.lines.map((l) => (
              <p key={l.new} data-line={l.new} />
            ))}
          </div>
        </article>
      </section>
    </WithRuler>
  );
  const { container, rerender } = render(drawn(""));
  rerender(drawn("A note over the files"));
  expect(measured).not.toHaveBeenCalled();
  const before = asked;
  laidOut();
  // Asked for again by the band it draws, the browser would report a loop and measure once more.
  expect(asked).toBe(before);
  const band = container.querySelector<HTMLElement>(".kd-ruler-band");
  expect([band?.style.getPropertyValue("--from"), band?.style.getPropertyValue("--size")]).toEqual(["0%", "50%"]);
});
