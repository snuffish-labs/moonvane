import type { FileDiff } from "@moonvane/core";
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { articleOf } from "../code/file-at.js";
import { IN_VIEW_AT } from "./in-view.js";
import { lengthOf, type RulerNote, rulerMarks } from "./ruler-marks.js";

/** Lines of the file, first to last; fractions while a drag moves between two. */
type Span = { from: number; to: number };

/**
 * The places in a file whose line is known (gaps, hunk heads, rows drawn or not), down the page. A deleted file's rows
 * have no new line, so theirs is the old one they take a comment on.
 */
const PLACES = ".kd-review-lines [data-line], .kd-review-row[data-side='old'][data-at]";
const NEW_PLACES = ".kd-review-lines [data-line]";

const lineAt = (el: HTMLElement | undefined) => Number(el?.dataset.line ?? el?.dataset.at);

/** The first of `count` places, in order, for which `is` holds; `count` when none does. */
function firstOf(count: number, is: (i: number) => boolean): number {
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (is(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** A file's article in the diffs, its places, and the part of the pane its stuck header leaves. */
function placesOf(pane: HTMLElement, file: FileDiff) {
  const article = articleOf(pane, file.path);
  if (!article) return null;
  const box = pane.getBoundingClientRect();
  const head = article.querySelector(".kd-review-file-head")?.getBoundingClientRect().height ?? 0;
  const places = article.querySelectorAll<HTMLElement>(file.status === "deleted" ? PLACES : NEW_PLACES);
  return {
    article: article.getBoundingClientRect(),
    places: [...places],
    box,
    top: box.top + head,
    bottom: box.bottom,
  };
}

/**
 * The lines of `file` in sight; null when the file is folded or starts below the pane. Removed lines and what shows
 * under a line have no line of their own now, so while they fill the pane it is the last line above them.
 */
function inSight(pane: HTMLElement, file: FileDiff, length: number): Span | null {
  const at = placesOf(pane, file);
  if (!at) return null;
  const { places, top, bottom } = at;
  const rect = (i: number) => places[i]?.getBoundingClientRect() ?? new DOMRect();
  const after = firstOf(places.length, (i) => rect(i).top >= bottom);
  if (after === 0) return null;
  const first = Math.min(
    after - 1,
    firstOf(places.length, (i) => rect(i).bottom > top),
  );
  // The last place in sight reaches to the next one's line: a gap holds more than one.
  const to = after === places.length ? length : lineAt(places[after]) - 1;
  // Until the file is read, the gap at its end starts past the length known.
  const from = Math.min(length, lineAt(places[first]));
  return { from, to: Math.max(from, to) };
}

/**
 * Scrolls the diffs so `line` of `file` is in the middle; a line in a gap or a folded hunk goes to what stands for it.
 * It stops at the file's ends, and keeps a short file the one in view, so the strip stays this file's during a drag.
 */
function scrollToLine(pane: HTMLElement, file: FileDiff, line: number) {
  const at = placesOf(pane, file);
  if (!at) return;
  const next = firstOf(at.places.length, (i) => lineAt(at.places[i]) > line);
  const place = at.places[Math.max(0, next - 1)];
  const spot = place?.getBoundingClientRect() ?? at.article;
  const { article, box } = at;
  const passes = box.top + box.height * IN_VIEW_AT;
  // A pixel inside each limit, since the pane may round where it scrolls to. At its very top the first file is in view.
  const [start, end] =
    article.height > box.height
      ? [article.top - box.top, article.bottom - box.bottom]
      : [
          Math.max(article.top - passes, -pane.scrollTop) + 1,
          Math.min(article.top - box.top, article.bottom - passes - 1),
        ];
  pane.scrollTop += Math.min(end, Math.max(start, spot.top + spot.height / 2 - (at.top + at.bottom) / 2));
}

const diffsIn = (box: HTMLElement | null) => box?.querySelector<HTMLElement>(".kd-review-diffs") ?? null;

const place = (from: number, to: number, length: number) =>
  ({ "--from": `${((from - 1) / length) * 100}%`, "--size": `${((to - from + 1) / length) * 100}%` }) as CSSProperties;

/**
 * The diffs with the overview ruler at their right (plan RX16): a strip for the whole length of the file in view, with
 * its changed hunks, threads, suggestions and drafts marked, and a band over the lines in sight. A press scrolls there,
 * and a drag scrolls along.
 */
export function WithRuler(props: {
  file: FileDiff | undefined;
  notes: readonly RulerNote[];
  /** How many lines the file has, once its view has read it; until then the strip ends where its last hunk does. */
  whole: number | null;
  /** The diffs (`.kd-review-diffs`). */
  children: ReactNode;
}) {
  const { file, notes, whole, children } = props;
  const box = useRef<HTMLDivElement>(null);
  const marks = useMemo(() => (file ? rulerMarks(file, notes) : []), [file, notes]);
  const length = file ? lengthOf(file, whole, marks) : 1;
  const [band, setBand] = useState<Span | null>(null);
  // How far the drag's pointer is from the line in the middle, so a band picked up at its edge doesn't jump.
  const grab = useRef<number | null>(null);

  const measure = () => {
    const diffs = diffsIn(box.current);
    const now = diffs && file ? inSight(diffs, file, length) : null;
    setBand((was) => (was?.from === now?.from && was?.to === now?.to ? was : now));
  };
  const latest = useRef(measure);
  latest.current = measure;
  const sized = useRef<ResizeObserver | null>(null);
  useLayoutEffect(() => {
    const diffs = diffsIn(box.current);
    if (!diffs) return;
    const onMove = () => latest.current();
    diffs.addEventListener("scroll", onMove, { passive: true });
    // It is told once the browser has laid the page out and before it paints, so the band is there at once.
    const resized = new ResizeObserver(() => flushSync(onMove));
    sized.current = resized;
    // A gap opened inside a file draws nothing here.
    const article = file && articleOf(diffs, file.path);
    if (article) resized.observe(article);
    return () => {
      diffs.removeEventListener("scroll", onMove);
      resized.disconnect();
    };
  }, [file]);
  // After each draw: a file folded, a hunk shut or a comment opened moves lines in or out of sight. Measuring here would
  // lay the page out for each draw; observed anew, the diffs are measured once, by the layout the browser does anyway.
  // Not after the ruler's own draw of its band, which leaves the props as they were: that would ask for one more round.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the props are what says that the review drew.
  useLayoutEffect(() => {
    const diffs = diffsIn(box.current);
    if (!diffs) return;
    sized.current?.unobserve(diffs);
    sized.current?.observe(diffs);
  }, [props]);

  const lineUnder = (e: PointerEvent<HTMLElement>) => {
    const strip = e.currentTarget.getBoundingClientRect();
    return 1 + ((e.clientY - strip.top) / strip.height) * length;
  };
  const go = (line: number) => {
    const diffs = diffsIn(box.current);
    if (diffs && file) scrollToLine(diffs, file, Math.min(length, Math.max(1, line)));
  };

  return (
    <div ref={box} className="kd-review-ruled">
      {children}
      {/* For the mouse, as a scrollbar is: the keys have ]c, ]t and ]s, and each mark's thing is read out at its line. */}
      <div
        className="kd-ruler"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          // The focus stays where the review's keys act.
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const line = lineUnder(e);
          const held =
            band !== null &&
            line >= band.from &&
            line <= band.to + 1 &&
            !(e.target as Element).closest(".kd-ruler-mark");
          grab.current = held ? line - (band.from + band.to) / 2 : 0;
          if (!held) go(line);
        }}
        onPointerMove={(e) => {
          if (grab.current !== null) go(lineUnder(e) - grab.current);
        }}
        onLostPointerCapture={() => {
          grab.current = null;
        }}
        onPointerUp={() => {
          grab.current = null;
        }}
      >
        {band && <div className="kd-ruler-band" style={place(band.from, band.to, length)} />}
        {marks.map((m, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: two suggestions can share a line, so a mark's place is its key.
            key={i}
            className="kd-ruler-mark"
            data-kind={m.kind}
            title={m.name}
            style={place(m.from, m.to, length)}
          />
        ))}
      </div>
    </div>
  );
}
