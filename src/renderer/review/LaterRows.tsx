// A hunk's lines before they are drawn: plain and unseen, for find and the ruler. The browser lays them out only once
// they come near the view, so opening a review doesn't take longer with each line in it.

import type { Hunk, DiffLine as Line } from "@moonvane/core";
import {
  type CSSProperties,
  createContext,
  Fragment,
  type Ref,
  type RefObject,
  use,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { CodeLooks } from "./code-look.js";
import { hangOf } from "./indent.js";
import { splitRows } from "./split.js";
import { hangIn, longestOf, wrappedRows } from "./wrapped-rows.js";

/**
 * How wide the diffs are and a character of their code, in pixels, for the rows not drawn yet to count how they wrap, and
 * the room a file's lines have in all and for their code, in characters. A review's files are all as wide.
 */
type Sizes = { diffs: number; char: number; across: number; unified: number; split: number };

export const DiffsSizes = createContext<Sizes | null>(null);

/** How many characters `.kd-review-chars` is wide. */
const PROBE = 100;

/** What `useSizes` measures: as wide as a file is in the diffs, with nothing in it. */
export function SizesProbe({ ref }: { ref: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} className="kd-review-probe" aria-hidden="true">
      <div className="kd-review-chars" />
      <div className="kd-review-rows-later" />
      <div data-split>
        <div className="kd-review-rows-later" />
      </div>
    </div>
  );
}

const px = (length: string) => Number.parseFloat(length) || 0;

function sizesOf(pane: HTMLElement, probe: HTMLElement): Sizes | null {
  const [chars, unified, split] = probe.querySelectorAll(".kd-review-chars, .kd-review-rows-later");
  const char = (chars?.getBoundingClientRect().width ?? 0) / PROBE;
  const across = probe.clientWidth;
  // Hidden, it has no width; the sizes stay the ones they were.
  if (!unified || !split || !pane.offsetWidth || !char || !across) return null;
  const inside = (rows: Element) => {
    const { paddingLeft, paddingRight, columnGap } = getComputedStyle(rows);
    return { all: across - px(paddingLeft) - px(paddingRight), gap: px(columnGap) };
  };
  const half = inside(split);
  return {
    ...{ diffs: pane.offsetWidth, char, across: across / char },
    ...{ unified: inside(unified).all / char, split: (half.all - half.gap) / 2 / char },
  };
}

/**
 * The sizes of `pane`, by the `SizesProbe` in it. They follow the pane's width, the code's size in Settings, and its
 * font once that has loaded.
 */
export function useSizes(pane: RefObject<HTMLElement | null>, probe: RefObject<HTMLElement | null>): Sizes | null {
  const [sizes, setSizes] = useState<Sizes | null>(null);
  // Before the first paint, so the scrollbar is right from the start.
  useLayoutEffect(() => {
    const [el, at] = [pane.current, probe.current];
    if (!el || !at) return;
    const measure = () => {
      const now = sizesOf(el, at);
      const isSame = (was: Sizes, now: Sizes) => (Object.keys(now) as (keyof Sizes)[]).every((k) => was[k] === now[k]);
      if (now) setSizes((was) => (was && isSame(was, now) ? was : now));
    };
    measure();
    const resized = new ResizeObserver(measure);
    for (const each of [el, at, ...at.children]) resized.observe(each);
    return () => resized.disconnect();
  }, [pane, probe]);
  return sizes;
}

/** How many characters of code fit across a row, and across a file. */
type Fit = { code: number; across: number };

/** What fits in a file whose line numbers have `digits`. The probe's gutter holds the three each has room for. */
function fitOf(sizes: Sizes, split: boolean, digits: number): Fit {
  const wider = Math.max(0, digits - 3);
  const code = split ? sizes.split - wider : sizes.unified - 2 * wider;
  return { code: Math.max(1, Math.floor(code)), across: sizes.across };
}

/**
 * A file whose lines aren't drawn yet: how many rows each hunk's lines wrap to, and as `room` how tall all of it is, so
 * the browser leaves it out until it comes near. Neither is there once they are drawn, nor for a file that shows none.
 */
export function useLaterFile(props: {
  hunks: readonly Hunk[];
  on: boolean;
  split: boolean;
  /** Whether the lines wrap; a split's always do. */
  wraps: boolean;
  /** How long its longest line number is. */
  digits: number;
  /** Whether its header has a button: its rule then comes on top of --file-head, and is otherwise part of it. */
  buttons: boolean;
  /** Whether its hunks' heads have a Revert, which makes them taller. */
  reverts: boolean;
  /** How many gaps' buttons stand between the hunks; null when what else shows there isn't counted. */
  gaps: number | null;
}): { rows: readonly number[]; room?: CSSProperties } {
  const { hunks, on, split, wraps, digits, buttons, reverts, gaps } = props;
  const { tabWidth } = useContext(CodeLooks);
  // Drawn, it doesn't ask, so its lines aren't drawn again as the diffs are measured.
  const sizes = on ? use(DiffsSizes) : null;
  const fit = useMemo(() => sizes && fitOf(sizes, split, digits), [sizes, split, digits]);
  const rows = useMemo(
    () => (on ? hunks.map((h) => rowsOf(h.lines, split, wraps, tabWidth, fit)) : []),
    [on, hunks, split, wraps, tabWidth, fit],
  );
  // Unwrapped, a line longer than fits takes a scrollbar's height.
  const scrolls = useMemo(() => {
    if (!on || split || wraps || !fit) return false;
    const lines = hunks.flatMap((h) => h.lines);
    return longestIn(lines, tabWidth) > fit.code;
  }, [on, hunks, split, wraps, tabWidth, fit]);
  if (!on || gaps === null) return { rows };
  const room = [
    `var(--file-head)${buttons ? " + var(--rule)" : ""}`,
    `${hunks.length} * ${reverts ? "var(--control-md)" : "var(--diff-head)"}`,
    `${gaps} * var(--diff-head)`,
    `${rows.reduce((n, count) => n + count, 0)} * var(--diff-row)`,
    ...(scrolls ? ["var(--space-2)"] : []),
  ];
  return { rows, room: { "--room": `calc(${room.join(" + ")})` } as CSSProperties };
}

const longestIn = (lines: readonly Line[], tab: number) =>
  longestOf(
    lines.map((l) => l.text),
    tab,
  );

/** How many rows a hunk's lines take, each as one until it is known what fits. */
function rowsOf(lines: readonly Line[], split: boolean, wraps: boolean, tab: number, fit: Fit | null): number {
  if (split) {
    const room = { first: fit?.code ?? Number.POSITIVE_INFINITY, hang: () => 0 };
    const tall = (l: Line | null) => (l ? wrappedRows(l.text, tab, room) : 1);
    return splitRows(lines).reduce((n, r) => n + Math.max(tall(r.left), tall(r.right)), 0);
  }
  if (!wraps || !fit) return lines.length;
  const room = { first: fit.code, hang: hangIn(fit.across * 0.4, tab) };
  return lines.reduce((n, l) => n + wrappedRows(l.text, tab, room), 0);
}

const NONE: readonly Line[] = [];

export function LaterRows(props: {
  lines: readonly Line[];
  /** How many rows they take. */
  rows: number | undefined;
  /** Whether they wait for Show: then it is empty, and there only for zen mode to know they weren't read. */
  waits: boolean;
  split: boolean;
  /** Whether the lines wrap; a split's always do. */
  wraps: boolean;
  /** Whether the file is deleted, so its lines go by their old number. */
  deleted: boolean;
}) {
  const { rows = 0, split, wraps, deleted } = props;
  const lines = props.waits ? NONE : props.lines;
  const { tabWidth } = useContext(CodeLooks);
  // Unwrapped, the longest line says whether the file scrolls sideways, which takes a scrollbar's height.
  const longest = useMemo(() => (split || wraps ? 0 : longestIn(lines, tabWidth)), [lines, split, wraps, tabWidth]);
  const drawn = useMemo(() => laterRows(lines, split, deleted, tabWidth), [lines, split, deleted, tabWidth]);
  return (
    <div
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
