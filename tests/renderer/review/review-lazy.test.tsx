// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { FileDiffView } from "../../../src/renderer/review/FileDiffView.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";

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

/** An IntersectionObserver that reports nothing until `show()` says, `within` act, that every watched element came into view. */
function stubObserver(within: (report: () => void) => void = act) {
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
    within(() => {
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
  // Until then the lines are laid out unseen, out of reach of screen readers and the keyboard.
  const later = document.querySelector(".kd-review-rows-later");
  expect(later?.getAttribute("aria-hidden")).toBe("true");
  expect(later?.hasAttribute("inert")).toBe(true);
  expect(screen.queryByText("const line0 = 0;")?.closest(".kd-review-rows-later")).toBe(later);
  expect(document.querySelector(".kd-review-hunk-head")).not.toBeNull();
  show();
  expect(screen.getByText("const line0 = 0;").closest(".kd-review-rows-later")).toBeNull();
  expect(document.querySelector(".kd-review-rows-later")).toBeNull();
});

it("never loses a file's height when it comes near before its hunks have come", async () => {
  // Without act, which would draw all there is to draw, the later hunks included.
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);
  const show = stubObserver(flushSync);
  const at = document.createElement("div");
  const now = () => [
    at.querySelector("article")?.hasAttribute("data-room"),
    at.querySelectorAll(".kd-review-row").length,
  ];
  const root = createRoot(at);
  const steps = new Promise((done) => {
    // Told right after the first draw, before React goes on with what can wait.
    new MutationObserver((_, first) => {
      first.disconnect();
      const before = now();
      // The file is watched from its effect on.
      flushSync(() => undefined);
      show();
      done([before, now()]);
    }).observe(at, { childList: true });
  });
  root.render(<FileDiffView file={fileOf("src/a.ts", 3)} folded={false} lines={async () => []} split={false} />);
  expect(await steps).toEqual([
    [true, 0],
    [false, 3],
  ]);
  root.unmount();
});

it("draws the lines of the files in sight as the review opens, before the browser says which are near", async () => {
  stubObserver();
  const nothing = () => Promise.reject(new Error("This isn't part of this test"));
  render(
    <ReviewView
      {...{ newer: () => Promise.resolve(0), onChat: () => undefined, send: () => undefined }}
      {...{ lines: nothing, revert: nothing, open: nothing, reviewed: nothing }}
      diff={() => Promise.resolve([fileOf("src/a.ts", 2000), fileOf("src/b.ts", 900), fileOf("src/c.ts", 5)])}
      sessionId="lazy"
      link="lazy-link"
    />,
  );
  await screen.findByRole("article", { name: "src/a.ts" });
  // The first is too large to show unasked, so it takes no room.
  const rows = ["a", "b", "c"].map((name) => {
    const file = screen.getByRole("article", { name: `src/${name}.ts` });
    return file.querySelectorAll(".kd-review-row").length;
  });
  expect(rows).toEqual([0, 900, 0]);
});

it("lays a hunk not drawn yet out as its drawn lines, wrapped and hung alike, so it keeps their height when drawn", () => {
  const show = stubObserver();
  const file = fileOf("src/a.ts", 2);
  const hunk = file.hunks[0] as FileDiff["hunks"][number];
  const long = { kind: "add" as const, text: `    const long = "${"x".repeat(300)}";`, new: 3 };
  render(
    <FileDiffView
      file={{ ...file, hunks: [{ ...hunk, lines: [...hunk.lines, long] }] }}
      folded={false}
      lines={() => Promise.resolve([])}
      split={false}
    />,
  );
  // Each line is a row of its own in the wrapped file, as tall as its text wraps to, never a count of rows.
  const layout = () =>
    [...document.querySelectorAll(".kd-review-later, .kd-review-row")].map((r) => [
      (r as HTMLElement).style.getPropertyValue("--hang"),
      r.querySelector(".kd-diff-code")?.textContent,
    ]);
  expect(document.querySelector(".kd-review-file")?.hasAttribute("data-wrap")).toBe(true);
  const before = layout();
  expect(before.map(([hang]) => hang)).toEqual(["4ch", "4ch", "8ch"]);
  expect(before.every(([, text]) => text !== undefined)).toBe(true);
  show();
  expect(document.querySelector(".kd-review-rows-later")).toBeNull();
  expect(layout()).toEqual(before);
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
