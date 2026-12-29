// A drawn file of very many lines. All of them are on the page, for the cursor, find, copy and notes, but the browser
// lays out only those near the view, or pressing Show on such a file stops the window for seconds.

import type { FileDiff } from "@moonvane/core";
import { type RefObject, useContext, useLayoutEffect, useState } from "react";
import { CodeLooks } from "./code-look.js";
import type { Editing } from "./edit-lines.js";
import type { OpenGaps } from "./gaps.js";
import { DiffsSizes } from "./LaterRows.js";
import { hangIn, longestOf, wrappedRows } from "./wrapped-rows.js";

const codeOf = (row: HTMLElement) => row.querySelector<HTMLElement>(".kd-diff-code");

/** How many pixels wide `row` has for code; 0 while it isn't shown. */
function widthOf(row: HTMLElement | undefined): number {
  const code = row && codeOf(row);
  if (!code) return 0;
  const { paddingLeft, paddingRight } = getComputedStyle(code);
  return code.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
}

/** The place of the longest of `texts`. */
function longestAt(texts: readonly string[], tab: number): number {
  const sizes = texts.map((text) => longestOf([text], tab));
  return sizes.indexOf(sizes.reduce((most, n) => Math.max(most, n), 0));
}

/**
 * Says of each line that shows in a `long` `article` how many rows it wraps to, in `--rows`, so it holds its room while
 * it is left out. The longest, `data-longest`, is never left out: without wrap it says how far the file scrolls sideways.
 */
export function LongFile(props: {
  article: RefObject<HTMLElement | null>;
  long: boolean;
  split: boolean;
  /** Whether its unified lines wrap; a split's always do. */
  wrap: boolean | undefined;
  /** What says which rows the file has and shows. They are counted again when it changes, not at each scroll. */
  folded: boolean;
  file: FileDiff;
  opened: OpenGaps;
  shut: ReadonlySet<number> | undefined;
  only: number | null | undefined;
  writes: number;
  editing: Editing | null;
}) {
  const { article, long, split, wrap, folded, file, opened, shut, only, writes, editing } = props;
  const wraps = split || wrap === true;
  // React has no `article` yet in the first effects of what is in it, and a file with comments has its lines from the start.
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => setMounted(true), []);
  const { tabWidth } = useContext(CodeLooks);
  const sizes = useContext(DiffsSizes);
  useLayoutEffect(() => {
    const el = article.current;
    if (!mounted || !el || !long) return;
    el.dataset.long = "";
    return () => {
      delete el.dataset.long;
    };
  }, [article, long, mounted]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the ones after `mounted` are why.
  useLayoutEffect(() => {
    const el = article.current;
    if (!mounted || !el || !long || !sizes) return;
    /** False while the review is hidden, when nothing has a width to count by. */
    const count = () => {
      const shown = [...el.querySelectorAll<HTMLElement>(".kd-review-row")].filter((row) => !row.closest("[hidden]"));
      const across = widthOf(shown[0]);
      if (across <= 0) return false;
      const texts = shown.map((row) => codeOf(row)?.textContent ?? "");
      const longest = wraps ? -1 : longestAt(texts, tabWidth);
      const room = {
        first: wraps ? Math.max(1, Math.floor(across / sizes.char)) : Number.POSITIVE_INFINITY,
        hang: split ? () => 0 : hangIn((sizes.diffs / sizes.char) * 0.4, tabWidth),
      };
      shown.forEach((row, i) => {
        row.style.setProperty("--rows", String(wrappedRows(texts[i] ?? "", tabWidth, room)));
        row.toggleAttribute("data-longest", i === longest);
      });
      return true;
    };
    if (count()) return;
    const sized = new ResizeObserver(() => count() && sized.disconnect());
    sized.observe(el);
    return () => sized.disconnect();
  }, [article, long, split, wraps, tabWidth, sizes, mounted, folded, file, opened, shut, only, writes, editing]);
  return null;
}
