// Zen mode in a review (plans ZM and ZS, decision 2030; boards ZM-first, ZM-change and ZS-change): one change at a
// time, with everything around it hidden.

import type { Chapter, FirstRead } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { MESSAGE_CHARS } from "@moonvane/core/protocol";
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
import type { Spot } from "./comments.js";
import type { Place } from "./Diffs.js";
import { isGenerated } from "./generated.js";
import { IN_VIEW_AT } from "./in-view.js";
import { firstChanged } from "./move.js";
import { isViewed, type Viewed } from "./viewed.js";
import "./zen.css";
import { TOGGLE_ZEN } from "./toggle-zen.js";
import { ZenChapter } from "./ZenStage.js";
import { firstLine, hunkAt, minutesFrom, runsOf, type Stop, stopKey, stopsOf } from "./zen-stops.js";

// Kept per pull request while the app runs, as viewed marks are, but not across launches.
const zenPulls = new Set<string>();

// The changes that showed in each pull request, by the file's version, kept as long. A push that changes a file starts it anew.
const shownIn = new Map<string, Set<string>>();

/** What the foot lists in zen mode: a change's keys, or the end page's with how many suggestions are left. */
export type ZenKeys = false | "change" | { suggestions: number };

const isZenKey = (e: KeyboardEvent) => isKey(e.nativeEvent, "pull.zen") && !typing(e.target);

/** The row or the element the focus is in, inside the change that shows. */
const isIn = (el: Element | null, at: Element | null) => el !== null && at !== null && at.contains(el);

/**
 * Where an element of the diffs is, as a stop: its file and the hunk it is in, the file's first one from its own top. Null
 * for what stands over the files.
 */
export function placeOfEl(el: Element): { path: string; hunk: number } | null {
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

/**
 * Where zen mode is in its changes, by what `at` says: past the last of them on the end page, whose key is this list's
 * own, so that another chapter starts at its first change. Reading starts at the first file that isn't viewed, and at the
 * first change where some are read `alone`.
 */
function placeIn(stops: Stop[], files: readonly FileDiff[], viewed: Viewed, at: string | null, alone: boolean) {
  const last = stops.at(-1);
  const endAt = last && `end ${stopKey(last)}`;
  const place = () => {
    if (at !== null && at === endAt) return stops.length;
    const found = stops.findIndex((s) => stopKey(s) === at);
    if (found >= 0) return found;
    if (alone) return 0;
    return Math.max(
      0,
      stops.findIndex((s) => files.some((f) => f.path === s.path && !isViewed(viewed, f))),
    );
  };
  return { index: place(), last, endAt };
}

/** What a change reads, which tells it from the others of its file wherever it stands there. */
const readsAs = (files: readonly FileDiff[], { path, hunk }: Stop) =>
  `${path} ${files
    .find((f) => f.path === path)
    ?.hunks[hunk]?.lines.map((l) => `${l.kind} ${l.text}`)
    .join("\n")}`;

/**
 * `placeIn`, which in a review whose files change as it is read (`changing`) follows the change it was at: to where it
 * stands in its file now, and once it is gone, as when it is taken back, to the one that has its place.
 */
function usePlace(
  stops: Stop[],
  files: readonly FileDiff[],
  viewed: Viewed,
  at: string | null,
  alone: boolean,
  changing: boolean | undefined,
) {
  const was = useRef<{ at: string; index: number; reads: string; files: readonly FileDiff[] } | null>(null);
  const place = placeIn(stops, files, viewed, at, alone);
  // With none to read yet, as while the changes are read again, it remembers where it was.
  if (!changing || stops.length === 0) return { ...place, reads: undefined };
  const before = was.current;
  if (before && before.at === at && before.files !== files) {
    const reads = (s: Stop) => readsAs(files, s) === before.reads;
    const same = stops[place.index];
    const moved = same && stopKey(same) === at && reads(same) ? place.index : stops.findIndex(reads);
    place.index = moved === -1 ? Math.min(before.index, stops.length) : moved;
  }
  const stop = stops[place.index];
  was.current = stop
    ? {
        at: stopKey(stop),
        index: place.index,
        reads: before?.files === files && before.at === stopKey(stop) ? before.reads : readsAs(files, stop),
        files,
      }
    : null;
  return { ...place, reads: was.current?.reads };
}

/**
 * What a change that has shown is remembered by: its lines on both sides, as the same file has other changes between two
 * pushes, and what it reads in a review whose files change.
 */
function seenKey(f: FileDiff, hunk: number, changing: boolean | undefined): string {
  if (changing) return readsAs([f], { path: f.path, hunk, chapter: null });
  const h = f.hunks[hunk];
  return `${f.blob} ${f.path} ${h?.oldStart},${h?.oldLines} ${h?.newStart},${h?.newLines}`;
}

/** What shows, by its key: a change, or the end page. Undefined out of zen. */
function keyShown(zen: boolean, stop: Stop | undefined, endAt: string | undefined): string | undefined {
  if (stop) return stopKey(stop);
  return zen ? endAt : undefined;
}

/** Where that is, for the title bar: "change 2 of 6 · ~15 min left". */
function whereIn(
  { stops, alone }: { stops: Stop[]; alone: boolean },
  index: number,
  chapters: Chapter[] | null,
  isRead: (s: Stop) => boolean,
): string {
  const which = alone ? " · open threads" : "";
  if (index === stops.length) return (stops.every(isRead) ? "all read" : "at the end") + which;
  const minutes = chapters && !alone && minutesFrom(stops, index, chapters);
  return `change ${index + 1} of ${stops.length}${minutes ? ` · ~${minutes} min left` : ""}${which}`;
}

/** The first change of the chapter after or before the one `stop` is in, or with none, the end. */
function chapterFrom(stops: Stop[], stop: Stop | undefined, by: 1 | -1): Stop | undefined {
  const here = stop ? stops.indexOf(stop) : stops.length;
  const runs = runsOf(stops, "chapter");
  const run = runs[runs.findLastIndex((r) => r.from <= here) + by];
  return run && stops[run.from];
}

/** The key of the change that shows a line; null where none does. */
function stopAt(files: readonly FileDiff[], { path, line, removed }: Place): string | null {
  const file = files.find((f) => f.path === path);
  const hunk = file && line !== null ? hunkAt(file, line, removed) : -1;
  return hunk === -1 ? null : stopKey({ path, hunk });
}

/**
 * The lines of a change to ask about: all of them as the file is now, or what it removes where it adds nothing. Null
 * where their code would leave no room for a question.
 */
function linesToAsk({ path, hunks }: FileDiff, at: number): Spot | null {
  const lines = hunks[at]?.lines ?? [];
  const removed = !lines.some((l) => l.kind === "add");
  const about = lines.flatMap((l) => (removed ? (l.kind === "del" ? l.old : undefined) : l.new) ?? []);
  const [line, end] = [about[0], about.at(-1)];
  if (line === undefined || end === undefined) return null;
  if (lines.reduce((sum, l) => sum + l.text.length + 1, 0) > MESSAGE_CHARS / 2) return null;
  return { path, line, removed, ...(end > line && { end }) };
}

/** The line to come out at where the cursor is on none: the first the change read changes. */
function lineOf(files: readonly FileDiff[], { path, hunk }: Stop): Place {
  return { path, ...firstLine(files.find((f) => f.path === path)?.hunks[hunk]) };
}

/** The line the cursor is on. */
function cursorPlace(): Spot | null {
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

/** The places another tab reads alone, and the diff, by its key, whose lines they are. */
type Among = { places: readonly Place[]; diff: string };

/**
 * The changes zen mode goes through: every one Files lists, or those `among` holds places in, which stay as threads are
 * settled meanwhile. Another diff, as after a push, has other lines at those numbers, so all of it is read.
 */
function useStops(files: readonly FileDiff[], chapters: Chapter[] | null, diff: string) {
  const every = useMemo(() => stopsOf(files, chapters), [files, chapters]);
  const [among, setAmong] = useState<Among | null>(null);
  const some = useMemo(() => {
    const keys = new Set(among?.diff === diff ? among.places.map((p) => stopAt(files, p)) : []);
    return every.filter((s) => keys.has(stopKey(s)));
  }, [every, files, among, diff]);
  const alone = some.length > 0;
  return { every, stops: alone ? some : every, alone, among: alone ? among : null, readAlone: setAmong };
}

/**
 * The change zen mode is at. It starts over as Files lists the changes between other pushes (`range`), where the same
 * place is another change, or as other changes are read alone.
 */
function useAt(range: string, among: Among | null) {
  const [at, setAt] = useState<string | null>(null);
  const [of, setOf] = useState({ range, among });
  if (of.range === range && of.among === among) return [at, setAt] as const;
  setOf({ range, among });
  const isOther = of.range !== range || among !== null;
  if (isOther) setAt(null);
  return [isOther ? null : at, setAt] as const;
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
  /**
   * What another tab reads alone, told as zen mode goes from it to Files: the open threads from Threads. Null for every
   * change Files lists.
   */
  only: () => Among | null;
  /** The diff Files shows, by its key, and the pushes it is between. */
  diff: string;
  range: string;
  /** The files Files lists, in its order, and the chapters it lists them by. */
  files: readonly FileDiff[];
  chapters: Chapter[] | null;
  /** Whether Files lists one chapter alone. */
  oneChapter: boolean;
  /** Claude's read, which says why a file matters. */
  read: Pick<FirstRead, "order"> | null;
  viewed: Viewed;
  /** The files change while they are read, as Claude works on: a change stays the same one for as long as it reads so. */
  changing?: boolean;
  /** Every change of a file has shown, and it was gone on from. */
  onRead: (file: FileDiff) => void;
  onLeave: (to: Place) => void;
  /** Its key does something else first, as going through findings one at a time. Whether it did. */
  instead?: () => boolean;
}) {
  const { key, root, narrow, active, onFiles, files, chapters, viewed, changing } = props;
  const { every, stops, alone, among, readAlone } = useStops(files, chapters, props.diff);
  const [on, setOn] = useState(() => zenPulls.has(key));
  const [at, setAt] = useAt(props.range, among);
  const onThere = on && !narrow && stops.length > 0;
  const zen = onThere && onFiles;
  const { index, last, endAt, reads } = usePlace(stops, files, viewed, at, alone, changing);
  const stop = zen ? stops[index] : undefined;
  const file = files.find((f) => f.path === stop?.path);
  const shown = keyShown(zen, stop, endAt);
  if (shown !== undefined && shown !== at) setAt(shown);

  const seen = shownIn.get(key) ?? new Set<string>();
  shownIn.set(key, seen);
  const keptKey = (f: FileDiff) => `kept ${f.blob} ${f.path}`;
  /** Goes on from the change that shows, which counts as read unless its lines still wait for Show. */
  const goTo = (next: string) => {
    setAt(next);
    if (!stop || !file || root.current?.querySelector(".kd-review-file:not([hidden]) .kd-review-rows-later")) return;
    seen.add(seenKey(file, stop.hunk, changing));
    // On from a file with each of its changes shown: it is viewed, unless you took that mark off it yourself.
    const to = next === endAt ? every.length : every.findIndex((s) => stopKey(s) === next);
    if (to <= every.indexOf(stop) || every[to]?.path === file.path || isViewed(viewed, file) || seen.has(keptKey(file)))
      return;
    if (every.every((s) => s.path !== file.path || seen.has(seenKey(file, s.hunk, changing)))) props.onRead(file);
  };
  const set = (next: boolean) => {
    if (next) zenPulls.add(key);
    else zenPulls.delete(key);
    setOn(next);
  };
  const diffs = () => root.current?.querySelector<HTMLElement>(".kd-review-diffs") ?? null;
  const comeOut = () => {
    set(false);
    const to = stop ?? last;
    if (to) props.onLeave(cursorPlace() ?? lineOf(files, to));
  };
  const goIn = () => {
    readAlone(onFiles ? null : props.only());
    // On already, it waits on Files where it was.
    if (!on) setAt(startAt(onFiles ? readingIn(diffs()) : null));
    set(true);
    props.toFiles();
  };
  const toggle = () => {
    if (props.instead?.() || narrow) return;
    if (on && onFiles) comeOut();
    else goIn();
  };
  /** Shows a change, or the first with what stands over it. */
  const showStop = (place: { path: string; hunk: number } | null) => {
    const to = place ?? stops[0];
    if (!to) return;
    // Going to another change than those read alone goes back to all of them.
    if (!stops.some((s) => stopKey(s) === stopKey(to))) readAlone(null);
    goTo(stopKey(to));
  };
  /** `held`: a held key runs past changes nobody could read. */
  const step = (by: 1 | -1, held = false) => {
    const to = stops[index + by];
    const next = to ? stopKey(to) : by === 1 ? endAt : undefined;
    if (next === undefined || next === at) return;
    if (held) setAt(next);
    else goTo(next);
  };

  // Space z comes from the window's leader as an event, and `reveal` from the diffs: the listeners read the latest here.
  // A generated file is no stop, so going to one is out of zen.
  const reveal = (place: { path: string; hunk: number } | null) =>
    place === null || every.some((s) => stopKey(s) === stopKey(place)) ? showStop(place) : set(false);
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
      // What stands over the files shows at the first change and at the end.
      if (el.closest(".kd-pull-above:not([hidden])")) return;
      const place = el.closest(".kd-pull-above") ? null : placeOfEl(el);
      if (place && stopKey(place) === latest.current.shown) return;
      // At once: what asked for it goes there next, and what is hidden takes no focus.
      flushSync(() => latest.current.reveal(place));
    };
    review.addEventListener(REVEAL, onReveal);
    return () => review.removeEventListener(REVEAL, onReveal);
  }, [zen, root]);

  // Out of zen every file is back: the change just read shows, unless what ended zen goes elsewhere.
  const left = useRef<{ path: string; hunk: number } | undefined>(undefined);
  useLayoutEffect(() => {
    if (stop) left.current = stop;
    else if (!zen && left.current && onFiles) {
      const { path, hunk } = left.current;
      left.current = undefined;
      const file = articleOf(root.current, path);
      (file?.querySelectorAll(".kd-review-hunk")[hunk] ?? file)?.scrollIntoView?.({ block: "center" });
    }
  }, [stop, zen, onFiles, root]);

  // Another change starts at its top with the cursor on the first line it changes, unless something else is being typed in.
  // One that takes the place of a change that is gone has its key, and starts as any other does.
  const starts = (stop && reads) ?? shown;
  const started = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const pane = root.current?.querySelector<HTMLElement>(".kd-review-diffs");
    const again = started.current === starts;
    started.current = starts;
    if (shown === undefined || !pane) return;
    // The pane beside another session became the active one: only the focus is new.
    if (!again) pane.scrollTop = 0;
    const file = pane.querySelector<HTMLElement>(".kd-review-file:not([hidden]), .kd-zen-end");
    const hunk = file?.querySelector(".kd-review-hunk:not([hidden])") ?? file ?? null;
    const focus = document.activeElement;
    if (!active || typing(focus) || focus?.closest('[role="dialog"]') || isIn(focusedAt(), hunk)) return;
    const row = firstChanged(hunk);
    if (!row || !putCursor(row)) file?.focus({ preventScroll: true });
  }, [shown, starts, active, root]);

  /** Takes its key, Esc, and J and K while in zen; whether it took the key. */
  const onKey = (e: KeyboardEvent): boolean => {
    const alone = !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || typing(e.target));
    const by = { j: 1, k: -1 }[e.key] as 1 | -1 | undefined;
    if (zen && alone && by && !(e.target as Element).closest('[role="dialog"]')) {
      e.preventDefault();
      // The sidebar's lists listen for J and K on the window.
      e.stopPropagation();
      step(by, e.repeat);
      return true;
    }
    if (!isZenKey(e) && !(zen && alone && e.key === "Escape")) return false;
    e.preventDefault();
    toggle();
    return true;
  };
  /** Whether a change has shown, or its file is viewed. */
  const isRead = (s: Stop) => {
    const f = files.find((x) => x.path === s.path);
    return f !== undefined && (isViewed(viewed, f) || seen.has(seenKey(f, s.hunk, changing)));
  };
  const run = runsOf(stops, "chapter").find((r) => r.from === index);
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
    where: zen ? whereIn({ stops, alone }, index, chapters, isRead) : null,
    atEnd: zen && !stop,
    /** Whether what stands over the files hides: it shows at the first change and at the end. */
    pastFirst: zen && index > 0 && index < stops.length,
    /** Which keys the foot lists: a change's, or the end page's. */
    keysAs: (suggestions: number): ZenKeys => zen && (stop ? "change" : { suggestions }),
    /** The file V marks: the one that is up, and none at the end. */
    fileForV: (other: () => FileDiff | undefined) => (zen ? file : other()),
    isRead,
    /** Leaves a file unviewed that you took the mark off, though every change of it has shown. */
    keep: (f: FileDiff) => void seen.add(keptKey(f)),
    /** The lines of the change shown, for a question about it, or the cursor's where they are too many. */
    lines: (): Spot | null => (stop && file ? (linesToAsk(file, stop.hunk) ?? cursorPlace()) : null),
    alone,
    /** Shows a change from the end page. */
    onGo: showStop,
    /**
     * Before the review goes to a place, `among` the files it can show: zen mode shows the change with that line, or the
     * file's first one, and leaves for a line no change has. With none, the first change, under what stands over it.
     */
    show: (place: Place | null, among = files) => {
      if (place === null) return showStop(null);
      const file = among.find((f) => f.path === place.path);
      const hunk = file && !isGenerated(file) ? hunkAt(file, place.line, place.removed) : -1;
      if (hunk === -1) set(false);
      else showStop({ path: place.path, hunk });
    },
    /** What a file shows: its one change, with why the file matters at its first, or nothing. */
    draws: (f: FileDiff) => {
      if (!zen) return {};
      if (!stop || f !== file) return { only: null };
      const why = stop.hunk === 0 ? props.read?.order.find((o) => o.path === f.path)?.why : undefined;
      return { only: stop.hunk, why, shut: undefined };
    },
    /** What stands over a file: the story of the chapter that starts at the change shown. */
    over: (f: FileDiff) =>
      f === file &&
      !alone &&
      chapters &&
      run &&
      run.first.chapter !== null && <ZenChapter chapters={chapters} at={run.first.chapter} />,
    onNext: () => step(1),
    /** ]] and [[: the first change of the next or previous chapter, and says which; null out of zen or without any. */
    chapter: (by: 1 | -1): string | null => {
      if (!zen || !chapters) return null;
      // Of all the changes, also while some are read alone.
      const to = chapterFrom(every, stop, by);
      // The chapter alone in Files is read: what is after it isn't here.
      if (!to && props.oneChapter) return null;
      if (!to) return `No ${by === 1 ? "next" : "previous"} chapter`;
      showStop(to);
      const among = stops.includes(to) ? stops : every;
      return `change ${among.indexOf(to) + 1} of ${among.length}`;
    },
    /** Out of zen for something else in the review, which takes the focus. */
    leave: () => set(false),
    /** Puts zen's keys before the review's others, which get every key zen doesn't take. */
    keys: (others: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
      if (!onKey(e)) others(e);
    },
    /** What stands over the files: at the end it is on the end page instead. */
    above: (node: ReactNode): ReactNode => (zen && !stop ? null : node),
    /** What shows only out of zen mode. */
    outside: (node: ReactNode): ReactNode => (zen ? null : node),
  };
}
