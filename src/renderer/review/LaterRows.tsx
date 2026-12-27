// A hunk's lines before they are drawn: plain and unseen, for find and the ruler. The browser lays them out only once
// they come near the view, so opening a review doesn't take longer with each line in it.

import type { DiffLine as Line } from "@moonvane/core";
import {
  type CSSProperties,
  createContext,
  Fragment,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CodeLooks } from "./code-look.js";
import { hangOf } from "./indent.js";
import { splitRows } from "./split.js";
import { hangIn, longestOf, wrappedRows } from "./wrapped-rows.js";

/** How wide the diffs are and a character of their code, in pixels, for the rows not drawn yet to count how they wrap. */
type Sizes = { diffs: number; char: number };

export const DiffsSizes = createContext<Sizes | null>(null);

/** How many characters the probe, `.kd-review-chars`, is wide. */
const PROBE = 100;

/**
 * The sizes of `pane`, whose `chars` is as wide as `PROBE` characters of its code. They follow the pane's width, the
 * code's size in Settings, and its font once that has loaded.
 */
export function useSizes(pane: RefObject<HTMLElement | null>, chars: RefObject<HTMLElement | null>): Sizes | null {
  const [sizes, setSizes] = useState<Sizes | null>(null);
  // Before the first paint, so the scrollbar is right from the start.
  useLayoutEffect(() => {
    const [el, probe] = [pane.current, chars.current];
    if (!el || !probe) return;
    const measure = () => {
      const [diffs, char] = [el.offsetWidth, probe.getBoundingClientRect().width / PROBE];
      // Hidden, it has no width; it keeps the one it had.
      if (diffs && char) setSizes((was) => (was?.diffs === diffs && was.char === char ? was : { diffs, char }));
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    resized.observe(probe);
    return () => resized.disconnect();
  }, [pane, chars]);
  return sizes;
}

const px = (length: string) => Number.parseFloat(length) || 0;

/** How many characters of code fit across a row, and across the diffs. */
type Fit = { code: number; diffs: number };

/**
 * What fits in `rows` as it stands. The code's paddings are its own, and the gap the one between a split's sides, so
 * asking for them doesn't lay out the lines inside.
 */
function fitOf(rows: HTMLElement, split: boolean, char: number): Fit | null {
  const { clientWidth } = rows;
  if (clientWidth === 0) return null;
  const { paddingLeft, paddingRight, columnGap } = getComputedStyle(rows);
  const all = clientWidth - px(paddingLeft) - px(paddingRight);
  const code = split ? (all - px(columnGap)) / 2 : all;
  return { code: Math.max(1, Math.floor(code / char)), diffs: clientWidth / char };
}

const NONE: readonly Line[] = [];

export function LaterRows(props: {
  lines: readonly Line[];
  /** Whether they wait for Show: then it is empty, and there only for zen mode to know they weren't read. */
  waits: boolean;
  split: boolean;
  /** Whether the lines wrap; a split's always do. */
  wraps: boolean;
  /** Whether the file is deleted, so its lines go by their old number. */
  deleted: boolean;
}) {
  const { split, wraps, deleted } = props;
  const lines = props.waits ? NONE : props.lines;
  const { tabWidth } = useContext(CodeLooks);
  const sizes = useContext(DiffsSizes);
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const now = box.current && sizes && fitOf(box.current, split, sizes.char);
    if (now) setFit((was) => (was?.code === now.code && was.diffs === now.diffs ? was : now));
  }, [split, sizes]);
  const rows = useMemo(() => {
    if (split) {
      const room = { first: fit?.code ?? Number.POSITIVE_INFINITY, hang: () => 0 };
      const tall = (l: Line | null) => (l ? wrappedRows(l.text, tabWidth, room) : 1);
      return splitRows(lines).reduce((n, r) => n + Math.max(tall(r.left), tall(r.right)), 0);
    }
    if (!wraps || !fit) return lines.length;
    const room = { first: fit.code, hang: hangIn(fit.diffs * 0.4, tabWidth) };
    return lines.reduce((n, l) => n + wrappedRows(l.text, tabWidth, room), 0);
  }, [lines, split, wraps, tabWidth, fit]);
  // Unwrapped, the longest line says whether the file scrolls sideways, which takes a scrollbar's height.
  const longest = useMemo(
    () =>
      split || wraps
        ? 0
        : longestOf(
            lines.map((l) => l.text),
            tabWidth,
          ),
    [lines, split, wraps, tabWidth],
  );
  const drawn = useMemo(() => laterRows(lines, split, deleted, tabWidth), [lines, split, deleted, tabWidth]);
  return (
    <div
      ref={box}
      className="kd-review-rows-later"
      style={{ "--rows": rows, "--longest": longest } as CSSProperties}
      aria-hidden="true"
      inert
    >
      {drawn}
    </div>
  );
}

/** A line's text alone, where its drawn row puts it, so it takes the height it will take. */
const later = (l: Line, deleted: boolean, tab: number) => (
  <div
    className="kd-review-later"
    style={{ "--hang": hangOf(l.text, tab) } as CSSProperties}
    // The line along the file, which the overview ruler scrolls to.
    data-line={deleted ? l.old : l.new}
  >
    <code className="kd-diff-code">{l.text}</code>
  </div>
);

/** The lines, unified or in the split's pairs. */
function laterRows(ls: readonly Line[], split: boolean, deleted: boolean, tab: number) {
  // biome-ignore lint/suspicious/noArrayIndexKey: lines only change when the whole list is replaced.
  if (!split) return ls.map((l, i) => <Fragment key={i}>{later(l, deleted, tab)}</Fragment>);
  return splitRows(ls).map((r, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: lines only change when the whole list is replaced.
    <Fragment key={i}>
      {r.left ? later(r.left, deleted, tab) : <div className="kd-review-empty" />}
      {r.right ? later(r.right, deleted, tab) : <div className="kd-review-empty" />}
    </Fragment>
  ));
}
