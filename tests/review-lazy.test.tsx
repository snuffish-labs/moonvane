// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FileDiffView } from "../src/renderer/review/ReviewView.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const fileOf = (path: string, rows: number): FileDiff => ({
  path,
  status: "added",
  binary: false,
  added: rows,
  removed: 0,
  blob: "b",
  hunks: [
    {
      oldStart: 0,
      oldLines: 0,
      newStart: 1,
      newLines: rows,
      section: "",
      lines: Array.from({ length: rows }, (_, i) => ({
        kind: "add" as const,
        text: `const line${i} = ${i};`,
        new: i + 1,
      })),
    },
  ],
});

/** An IntersectionObserver that reports nothing until `show()` says every watched element came into view. */
function stubObserver() {
  const watching: { cb: IntersectionObserverCallback; els: Element[] }[] = [];
  class Observer {
    cb: IntersectionObserverCallback;
    els: Element[] = [];
    constructor(cb: IntersectionObserverCallback) {
      this.cb = cb;
      watching.push(this);
    }
    observe(el: Element) {
      this.els.push(el);
    }
    disconnect() {}
  }
  vi.stubGlobal("IntersectionObserver", Observer);
  return () =>
    act(() => {
      for (const w of watching)
        w.cb(
          w.els.map((target) => ({ isIntersecting: true, target }) as IntersectionObserverEntry),
          w as never,
        );
    });
}

it("draws a file's rows only once it comes near the view, keeping its hunk header for J and K", () => {
  const show = stubObserver();
  render(<FileDiffView file={fileOf("src/a.ts", 3)} folded={false} lines={() => Promise.resolve([])} split={false} />);
  expect(screen.queryByText("const line0 = 0;")).toBeNull();
  expect(document.querySelector(".kd-review-hunk-head")).not.toBeNull();
  expect(document.querySelector(".kd-review-rows-later")).not.toBeNull();
  show();
  expect(document.body.textContent).toContain("const line0 = 0;");
  expect(document.querySelector(".kd-review-rows-later")).toBeNull();
});

it("starts a very large diff folded, and shows it on Show", () => {
  render(
    <FileDiffView
      file={fileOf("db/migration.sql", 1200)}
      folded={false}
      lines={() => Promise.resolve([])}
      split={false}
    />,
  );
  expect(screen.getByText(/Large diff · 1,200 lines/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("const line0 = 0;");
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  expect(document.body.textContent).toContain("const line0 = 0;");
});

it("draws a file with notes under its lines at once, so N can reach a suggestion far down the list", () => {
  stubObserver();
  render(
    <FileDiffView
      file={fileOf("src/b.ts", 3)}
      folded={false}
      keepDrawn
      lines={() => Promise.resolve([])}
      split={false}
    />,
  );
  expect(document.body.textContent).toContain("const line0 = 0;");
});
