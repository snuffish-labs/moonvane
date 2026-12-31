// @vitest-environment jsdom

import { cleanup, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { cursorAt, putCursor, useCodeField } from "../../../src/renderer/code/code-field.js";

afterEach(cleanup);

const row = (at: number) => document.querySelector(`.kd-review-row[data-at="${at}"]`) as HTMLElement;
const code = (at: number) => row(at).querySelector(".kd-diff-code") as HTMLElement;

beforeEach(() => {
  const line = (at: number) =>
    `<div class="kd-review-row" data-at="${at}"><div class="kd-diff-line" data-new="${at}"><code class="kd-diff-code">retry(${at});</code></div></div>`;
  document.body.innerHTML = `<article aria-label="a.ts"><div class="kd-review-lines" role="textbox" tabindex="0">${line(1)}${line(2)}</div></article>`;
});

/** The field with its cursor on line 1, and what React does as colours arrive: new text in each line, then the effects. */
function field() {
  const article = { current: document.querySelector("article") };
  let colour = () => {};
  const { rerender } = renderHook(() => {
    useLayoutEffect(() => colour());
    useCodeField(article);
  });
  putCursor(row(1), 3);
  document.dispatchEvent(new Event("selectionchange"));
  return () => {
    colour = () => {
      for (const at of [1, 2]) code(at).replaceChildren(document.createTextNode(`retry(${at});`));
    };
    rerender();
  };
}

it("keeps the cursor's place as the lines under it are drawn anew", () => {
  const colour = field();
  colour();
  expect(cursorAt()).toEqual({ row: row(1), column: 3 });
});

it("leaves the cursor on the line it went to just before the lines are drawn anew", () => {
  const colour = field();
  // The browser says that it moved only later.
  putCursor(row(2), 4);
  colour();
  expect(cursorAt()).toEqual({ row: row(2), column: 4 });
});

it("keeps where a selection starts when it grew to another line just before the lines are drawn anew", () => {
  const colour = field();
  window.getSelection()?.extend(code(2).firstChild as Node, 5);
  colour();
  const selection = window.getSelection();
  expect(row(1).contains(selection?.anchorNode ?? null)).toBe(true);
  expect(selection?.anchorOffset).toBe(3);
  expect(cursorAt()?.row).toBe(row(2));
});

it("keeps what was selected in the cursor's own line just before the lines are drawn anew", () => {
  const colour = field();
  const text = code(1).firstChild as Node;
  window.getSelection()?.setBaseAndExtent(text, 0, text, 5);
  colour();
  expect(window.getSelection()?.toString()).toBe("retry");
});
