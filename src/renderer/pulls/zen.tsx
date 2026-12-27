// Zen mode in a teammate's pull request's review (plan ZM, decision 0040; boards ZM-first and ZM-change): one change at a
// time, with everything around it hidden.

import type { Chapter, FirstRead } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { isKey } from "../bound-keys.js";
import { cursorRow, focusedAt, putCursor, REVEAL, takesComment } from "../code/code-field.js";
import { articleOf, pathAt } from "../code/file-at.js";
import { typing } from "../keys.js";
import type { Place } from "../review/Diffs.js";
import { isGenerated } from "../review/generated.js";
import { IN_VIEW_AT } from "../review/in-view.js";
import { firstChanged } from "../review/move.js";
import { isViewed, type Viewed } from "../review/viewed.js";
import { TOGGLE_ZEN } from "./count.js";
import { ZenChapter } from "./ZenStage.js";
import { chapterRuns, firstLine, hunkAt, minutesFrom, stopKey, stopsOf } from "./zen-stops.js";

// Kept per pull request while the app runs, as viewed marks are, but not across launches.
const zenPulls = new Set<string>();

const isZenKey = (e: KeyboardEvent) => isKey(e.nativeEvent, "pull.zen") && !typing(e.target);

/** Handles `gg` and `G` end-of-list motions; returns true when the event was handled. */
export function endKey(
  e: KeyboardEvent,
  pendingG: { current: boolean },
  onFirst: () => void,
  onLast: () => void,
): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return false;
  if (e.key === "G" && e.shiftKey) {
    pendingG.current = false;
    onLast();
  } else if (e.key === "g" && !e.shiftKey) {
    const second = pendingG.current;
    pendingG.current = !second;
    if (second) onFirst();
  } else {
    pendingG.current = false;
    return false;
  }
  e.preventDefault();
  e.stopPropagation();
  return true;
}

/** Resolves ArrowLeft/ArrowRight/Home/End inside a horizontal tablist. */
export function arrowTab<T extends string>(key: string, tabs: readonly T[], current: T): T | undefined {
  const i = tabs.indexOf(current);
  if (key === "ArrowRight") return tabs[(i + 1) % tabs.length];
  if (key === "ArrowLeft") return tabs[(i - 1 + tabs.length) % tabs.length];
  if (key === "Home") return tabs[0];
  return key === "End" ? tabs.at(-1) : undefined;
}

/** The row or the element the focus is in, inside the change that shows. */
const isIn = (el: Element | null, at: Element | null) => el !== null && at !== null && at.contains(el);

/**
 * Where an element of the diffs is, as a stop: its file and the hunk it is in, the file's first one from its own top. Null
 * for what stands over the files.
 */
function placeOfEl(el: Element): { path: string; hunk: number } | null {
  const path = pathAt(el);
  const head = el.closest(".kd-review-hunk")?.querySelector(HUNK);
  const heads = [...(el.closest(".kd-review-file")?.querySelectorAll(HUNK) ?? [])];
  return path ? { path, hunk: head ? heads.indexOf(head) : 0 } : null;
}

/** The change zen mode starts at from what is being read; null starts it anew. */
function startAt(reading: Element | null): string | null {
  const place = reading && placeOfEl(reading);
  return place && stopKey(place);
}

/** The line the cursor is on. */
function cursorPlace(): Place | null {
  const row = takesComment(cursorRow());
  const path = row && pathAt(row);
  return path ? { path, line: Number(row.dataset.at), removed: row.dataset.side === "old" } : null;
}

const HUNK = ".kd-review-hunk-head";

/** The change being read in the diffs: the one the focus is in, else the first a third of the way down; null at their top. */
function readingIn(diffs: HTMLElement | null): Element | null {
  if (!diffs) return null;
  const at = focusedAt();
  if (at?.closest(".kd-review-hunk") && diffs.contains(at)) return at;
  if (diffs.scrollTop === 0) return null;
  const region = diffs.getBoundingClientRect();
  const line = region.top + region.height * IN_VIEW_AT;
  const below = (head: Element) => (head.closest(".kd-review-hunk")?.getBoundingClientRect().bottom ?? 0) > line;
  return [...diffs.querySelectorAll(HUNK)].find(below) ?? null;
}

/**
 * The review `key`'s zen mode (plan ZM1): one change at a time, on Files. Its key and Space z toggle it, from
 * another tab too (`toFiles`), and Esc leaves it. In a window below 960px (`narrow`) the review is one column already, so
 * it does nothing. A narrow pane still has it: zen hides the sidebar, which widens the pane. `active` is whether this is
 * the review the window's keys act on.
 *
 * Every file stays drawn by the review and only hides, so that a comment being written keeps its text, and the review's
 * motions find what they go to: they ask for it with `reveal`, and `onLeave` is told where to go back to.
 */
export function useZen(props: {
  key: string;
  root: RefObject<HTMLElement | null>;
  narrow: boolean;
  active: boolean;
  onFiles: boolean;
  toFiles: () => void;
  /** The files Files lists, in its order, and the chapters it lists them by. */
  files: readonly FileDiff[];
  chapters: Chapter[] | null;
  /** Whether Files lists one chapter alone. */
  oneChapter: boolean;
  /** Claude's read, which says why a file matters. */
  read: Pick<FirstRead, "order"> | null;
  viewed: Viewed;
  onLeave: (to: Place) => void;
}) {
  const { key, root, narrow, active, onFiles, files, chapters, viewed } = props;
  const stops = useMemo(() => stopsOf(files, chapters), [files, chapters]);
  const [on, setOn] = useState(() => zenPulls.has(key));
  const [at, setAt] = useState<string | null>(null);
  const onThere = on && !narrow && stops.length > 0;
  const zen = onThere && onFiles;
  const found = stops.findIndex((s) => stopKey(s) === at);
  // Reading starts at the first file that isn't viewed. Set as it draws, so that marking it viewed doesn't move on.
  const first = Math.max(
    0,
    stops.findIndex((s) => files.some((f) => f.path === s.path && !isViewed(viewed, f))),
  );
  const index = found >= 0 ? found : first;
  const stop = zen ? stops[index] : undefined;
  const file = files.find((f) => f.path === stop?.path);
  const shown = stop && stopKey(stop);
  if (shown !== undefined && shown !== at) setAt(shown);

  const set = (next: boolean) => {
    if (next) zenPulls.add(key);
    else zenPulls.delete(key);
    setOn(next);
  };
  const diffs = () => root.current?.querySelector<HTMLElement>(".kd-review-diffs") ?? null;
  const toggle = () => {
    if (narrow) return;
    if (on && onFiles) {
      set(false);
      if (stop) props.onLeave(cursorPlace() ?? { path: stop.path, ...firstLine(file?.hunks[stop.hunk]) });
      return;
    }
    // On already, it waits on Files where it was.
    if (!on) setAt(startAt(onFiles ? readingIn(diffs()) : null));
    set(true);
    props.toFiles();
  };
  /** Shows a change, or the first with what stands over it. */
  const showStop = (place: { path: string; hunk: number } | null) => {
    const to = place ?? stops[0];
    if (to) setAt(stopKey(to));
  };
  const step = (by: 1 | -1) => {
    const to = stops[index + by];
    if (to) setAt(stopKey(to));
  };

  // Space z comes from the window's leader as an event, and `reveal` from the diffs: the listeners read the latest here.
  // A generated file is no stop, so going to one is out of zen.
  const reveal = (place: { path: string; hunk: number } | null) =>
    place === null || stops.some((s) => stopKey(s) === stopKey(place)) ? showStop(place) : set(false);
  const latest = useRef({ toggle, reveal, shown });
  latest.current = { toggle, reveal, shown };
  useEffect(() => {
    if (!active) return;
    const onZen = () => latest.current.toggle();
    window.addEventListener(TOGGLE_ZEN, onZen);
    return () => window.removeEventListener(TOGGLE_ZEN, onZen);
  }, [active]);
  useEffect(() => {
    const review = root.current;
    if (!zen || !review) return;
    const onReveal = (e: Event) => {
      const el = e.target as Element;
      const place = el.closest(".kd-pull-above") ? null : placeOfEl(el);
      if (place && stopKey(place) === latest.current.shown) return;
      // At once: what asked for it goes there next, and what is hidden takes no focus.
      flushSync(() => latest.current.reveal(place));
    };
    review.addEventListener(REVEAL, onReveal);
    return () => review.removeEventListener(REVEAL, onReveal);
  }, [zen, root]);

  // Out of zen every file is back: the change just read shows, unless what ended zen goes elsewhere.
  const last = useRef<{ path: string; hunk: number } | undefined>(undefined);
  useLayoutEffect(() => {
    if (stop) last.current = stop;
    else if (last.current && onFiles) {
      const { path, hunk } = last.current;
      last.current = undefined;
      const file = articleOf(root.current, path);
      (file?.querySelectorAll(".kd-review-hunk")[hunk] ?? file)?.scrollIntoView?.({ block: "center" });
    }
  }, [stop, onFiles, root]);

  // Another change starts at its top with the cursor on the first line it changes, unless something else is being typed in.
  const started = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const pane = root.current?.querySelector<HTMLElement>(".kd-review-diffs");
    const again = started.current === shown;
    started.current = shown;
    if (shown === undefined || !pane) return;
    // The pane beside another session became the active one: only the focus is new.
    if (!again) pane.scrollTop = 0;
    const file = pane.querySelector<HTMLElement>(".kd-review-file:not([hidden])");
    const hunk = file?.querySelector(".kd-review-hunk:not([hidden])") ?? file ?? null;
    const focus = document.activeElement;
    if (!active || typing(focus) || focus?.closest('[role="dialog"]') || isIn(focusedAt(), hunk)) return;
    const row = firstChanged(hunk);
    if (!row || !putCursor(row)) file?.focus({ preventScroll: true });
  }, [shown, active, root]);

  /** Takes its key, Esc, and J and K while in zen; whether it took the key. */
  const onKey = (e: KeyboardEvent): boolean => {
    const alone = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || typing(e.target));
    const by = { j: 1, k: -1 }[e.key] as 1 | -1 | undefined;
    if (zen && alone && by && !(e.target as Element).closest('[role="dialog"]')) {
      e.preventDefault();
      // The sidebar's lists listen for J and K on the window.
      e.stopPropagation();
      step(by);
      return true;
    }
    if (!isZenKey(e) && !(zen && alone && e.key === "Escape")) return false;
    e.preventDefault();
    toggle();
    return true;
  };
  const run = chapterRuns(stops).find((r) => r.from === index);
  const minutes = chapters && minutesFrom(stops, index, chapters);
  return {
    on: zen,
    /** Whether Files is in zen mode when it shows, from another tab too. */
    onThere,
    /** The mark on the review's panel, for its styles. */
    panel: zen || undefined,
    stops,
    /** The file whose change shows, and where the change is among the others; none and -1 out of zen. */
    file,
    index: zen ? index : -1,
    /** Where that is, for the title bar: "change 2 of 6 · ~15 min left". */
    where: zen ? `change ${index + 1} of ${stops.length}${minutes ? ` · ~${minutes} min left` : ""}` : null,
    /**
     * Before the review goes to a place, `among` the files it can show: zen mode shows the change with that line, or the
     * file's first one, and leaves for a line no change has. With none, the first change, under what stands over it.
     */
    show: (place: Place | null, among = files) => {
      const to = among.find((f) => f.path === place?.path);
      const hunk = to && !isGenerated(to) ? hunkAt(to, place?.line ?? null, place?.removed) : -1;
      if (place === null) showStop(null);
      else if (hunk === -1) set(false);
      else showStop({ path: place.path, hunk });
    },
    /** What a file shows: its one change, with why the file matters at its first, or nothing. */
    draws: (f: FileDiff) => {
      if (!stop) return {};
      if (f !== file) return { only: null };
      const why = stop.hunk === 0 ? props.read?.order.find((o) => o.path === f.path)?.why : undefined;
      return { only: stop.hunk, why, shut: undefined };
    },
    /** What stands over a file: the story of the chapter that starts at the change shown. */
    over: (f: FileDiff) =>
      f === file && chapters && run && run.chapter !== null && <ZenChapter chapters={chapters} at={run.chapter} />,
    onNext: () => step(1),
    /** ]] and [[: the first change of the next or previous chapter, and says which; null out of zen or without any. */
    chapter: (by: 1 | -1): string | null => {
      if (!zen || !chapters) return null;
      const runs = chapterRuns(stops);
      const run = runs[runs.findLastIndex((r) => r.from <= index) + by];
      const to = run && stops[run.from];
      // The chapter alone in Files is read: what is after it isn't here.
      if (!to && props.oneChapter) return null;
      if (!to) return `No ${by === 1 ? "next" : "previous"} chapter`;
      setAt(stopKey(to));
      return `change ${run.from + 1} of ${stops.length}`;
    },
    /** Out of zen for something else in the review, which takes the focus. */
    leave: () => set(false),
    /** Puts zen's keys before the review's others, which get every key zen doesn't take. */
    keys: (others: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
      if (!onKey(e)) others(e);
    },
    /** What shows only out of zen mode. */
    outside: (node: ReactNode): ReactNode => (zen ? null : node),
  };
}
