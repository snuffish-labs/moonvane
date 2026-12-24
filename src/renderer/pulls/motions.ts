import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { typing } from "../keys.js";
import { focusedAt, goToTop, land, lineOver, OPEN_ROW } from "../review/code-field.js";

/** What a pull request's review moves to by key (plan RX13, decision 0040). */
type Kind = "change" | "thread" | "suggestion" | "file";

/** A Vim-style move in a review: to a change, thread, suggestion, file or chapter, the open file's ends, or a fold. */
export type Motion =
  | { to: Kind; by: 1 | -1 }
  | { to: "chapter"; by: 1 | -1 }
  | { to: "top" | "bottom" }
  | { to: "fold"; open: boolean }
  | { to: "definition" };

const MOTIONS: Record<string, Motion> = {
  "]c": { to: "change", by: 1 },
  "[c": { to: "change", by: -1 },
  "]t": { to: "thread", by: 1 },
  "[t": { to: "thread", by: -1 },
  "]s": { to: "suggestion", by: 1 },
  "[s": { to: "suggestion", by: -1 },
  "]f": { to: "file", by: 1 },
  "[f": { to: "file", by: -1 },
  "]]": { to: "chapter", by: 1 },
  "[[": { to: "chapter", by: -1 },
  gg: { to: "top" },
  G: { to: "bottom" },
  gd: { to: "definition" },
  zc: { to: "fold", open: false },
  zo: { to: "fold", open: true },
};

/** Keys that only change the next one. */
const MODIFIERS = new Set(["Shift", "Alt", "Meta", "Control"]);

/** The keys that start a motion of two. */
const PREFIXES = new Set(["]", "[", "g", "z"]);

/** What `key` does after `pending`, the prefix typed before it ("" for none): a motion, a prefix to wait on, or nothing. */
export function readMotion(pending: string, key: string): Motion | string | null {
  const motion = MOTIONS[pending + key];
  if (motion) return motion;
  return pending === "" && PREFIXES.has(key) ? key : null;
}

const SELECTORS: Record<Kind, string> = {
  change: ".kd-review-hunk-head",
  thread: ".kd-pull-thread",
  suggestion: "[data-suggestion]",
  file: ".kd-review-file",
};

/** The line or the element the focus is on inside `diffs`, or null when it is on the diffs themselves or elsewhere. */
function cursorIn(diffs: HTMLElement): Element | null {
  const at = focusedAt();
  return at !== null && at !== diffs && diffs.contains(at) ? at : null;
}

/**
 * The line the cursor goes to for `el`: the first one a hunk changes, or the one a thread or a suggestion stands under.
 * Null where that isn't in a field, as above the files or in a folded hunk: `el` takes the focus itself.
 */
function lineOf(el: HTMLElement, kind: Kind): HTMLElement | null {
  if (kind === "file") return null;
  if (kind !== "change") return lineOver(el);
  const lines = el
    .closest(".kd-review-hunk")
    ?.querySelectorAll('[role="textbox"] .kd-diff-line:not([data-kind="ctx"])');
  const rows = [...(lines ?? [])].map((line) => line.closest<HTMLElement>(".kd-review-row"));
  // In Split the cursor stays on its side where the change has a line there.
  return rows.find((row) => row?.matches(OPEN_ROW)) ?? rows[0] ?? null;
}

/** Goes to a thread or a suggestion, which opens as it gets the focus, and leaves the cursor on its line. */
export function landOn(el: HTMLElement, kind: Kind): void {
  const line = lineOf(el, kind);
  if (kind === "file") goToTop(el);
  else el.focus({ preventScroll: line !== null });
  if (line) land(line);
}

/** Where a motion can stop: what takes the cursor or the focus there, and the element it goes to. */
type Stop = readonly [at: HTMLElement, el: HTMLElement];

/** Which of `stops` is the next (`by` 1) or the previous from `from`; past either end when there is none. */
function stepFrom(from: Element | null, stops: Stop[], by: 1 | -1): number {
  if (!from) return by === 1 ? 0 : stops.length - 1;
  const holds = ([at, el]: Stop) => at.contains(from) || el.contains(from);
  // Two suggestions can share a line, and the current one is where N or ]s went.
  const current = stops.findIndex((stop) => holds(stop) && stop[1].dataset.current === "true");
  const on = current >= 0 ? current : stops.findIndex(holds);
  if (on >= 0) return on + by;
  // Between two of them, the one before the focus counts as the one it is on, so ]c goes to the next change.
  const before = stops.filter(([at]) => at.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING).length;
  return by === 1 ? before : before - 1;
}

/**
 * Moves the focus to the next (`by` 1) or previous `kind` in `diffs`, counted from the focus, going round the ends
 * with `wrap`; from no focus, the first or the last. Says where it landed, as the status bar shows it.
 */
export function move(diffs: HTMLElement, kind: Kind, by: 1 | -1, wrap: boolean): string {
  const all = [...diffs.querySelectorAll<HTMLElement>(SELECTORS[kind])];
  if (all.length === 0) return `No ${kind}s`;
  const each = all.map((el): Stop => [lineOf(el, kind) ?? el, el]);
  // Two threads under one line are one stop: from there the next would be the same line again. A suggestion opens as it
  // is gone to, so each is a stop of its own.
  const stops = kind === "suggestion" ? each : each.filter(([at], i) => each.findIndex((s) => s[0] === at) === i);
  let to = stepFrom(cursorIn(diffs), stops, by);
  if (to < 0 || to >= stops.length) {
    if (!wrap) return `No ${by === 1 ? "next" : "previous"} ${kind}`;
    to = (to + stops.length) % stops.length;
  }
  const el = stops[to]?.[1];
  if (!el) return `No ${kind}s`;
  landOn(el, kind);
  return `${kind} ${all.indexOf(el) + 1} of ${all.length}`;
}

/** gg and G: the focus to the top or the bottom of the file it is in, else of the first file. */
function end(diffs: HTMLElement, to: "top" | "bottom"): string | null {
  const file = cursorIn(diffs)?.closest<HTMLElement>(".kd-review-file") ?? diffs.querySelector(".kd-review-file");
  if (!file) return null;
  const path = file.getAttribute("aria-label") ?? "";
  if (to === "top") {
    goToTop(file);
    return `Top of ${path}`;
  }
  // A file whose rows aren't drawn yet ends at its last hunk's head.
  const last = [...file.querySelectorAll<HTMLElement>(`${OPEN_ROW}, .kd-review-hunk-head`)].at(-1) ?? file;
  if (last.matches(".kd-review-row")) land(last);
  else last.focus();
  return `Bottom of ${path}`;
}

/** A hunk the review folds to its head, by its file and its place in that file. */
type Fold = { path: string; hunk: number; open: boolean };

/** zc and zo: the hunk the focus is in, which keeps the focus on its head once its lines fold away. */
function fold(diffs: HTMLElement, open: boolean, onFold: (f: Fold) => void): string | null {
  const head = cursorIn(diffs)?.closest(".kd-review-hunk")?.querySelector<HTMLElement>(".kd-review-hunk-head");
  const file = head?.closest(".kd-review-file");
  if (!head || !file) return null;
  const heads = [...diffs.querySelectorAll(SELECTORS.change)];
  onFold({
    path: file.getAttribute("aria-label") ?? "",
    hunk: [...file.querySelectorAll(SELECTORS.change)].indexOf(head),
    open,
  });
  head.focus();
  return `change ${heads.indexOf(head) + 1} of ${heads.length} ${open ? "unfolded" : "folded"}`;
}

/** A key no motion reads: with ⌘ or Ctrl, typed in a field, or in a sheet over the review, which keeps its keys. */
function notMotion(e: KeyboardEvent): boolean {
  // Some Mac layouts (Swerty) type [ and ] with Option.
  const other = e.metaKey || e.ctrlKey || (e.altKey && !"[]".includes(e.key));
  // The peek is no sheet: gd there goes on to the line's next name.
  return other || typing(e.target) || (e.target as Element).closest('[role="dialog"]:not(.kd-peek)') !== null;
}

/**
 * The review's motions, read from its keys on Files: in the files, the moves and folds over the diffs; in Chapters,
 * ]] and [[. `keys` puts them before the review's other keys, which get every key that ends no motion; `shut` is the
 * hunks zc folded, by file.
 */
export function useMotions(props: {
  diffs: () => HTMLElement | null;
  /** Which diff is loaded: another push range or head has other hunks, so the folds start over. */
  diff: string;
  /** Whether the review shows its Files tab, where the motions act; elsewhere, as in Threads, [ and ] are not theirs. */
  onFiles: boolean;
  lens: "files" | "chapters";
  wrap: boolean;
  onChapter: (by: 1 | -1) => void;
  /** gd: peeks at a name's definition; what to say when there is no name to look up. */
  onDefinition: () => string | null;
  onLanded: (where: string) => void;
}) {
  const pending = useRef("");
  const [shut, setShut] = useState<ReadonlyMap<string, ReadonlySet<number>>>(new Map());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new diff is why the folds start over.
  useEffect(() => setShut(new Map()), [props.diff]);
  const onFold = ({ path, hunk, open }: Fold) => {
    const next = new Set(shut.get(path));
    if (open) next.delete(hunk);
    else next.add(hunk);
    setShut(new Map(shut).set(path, next));
  };
  /** Unfolds every hunk of `path`, so a jump to one of its lines finds the line drawn. */
  const unfold = (path: string) => {
    const next = new Map(shut);
    if (next.delete(path)) setShut(next);
  };
  const moveIn = (diffs: HTMLElement, motion: Exclude<Motion, { to: "definition" | "chapter" }>): string | null => {
    // From inside the peek there is no place in the diffs to move from.
    if (document.activeElement?.closest(".kd-peek")) return null;
    if (motion.to === "fold") return fold(diffs, motion.open, onFold);
    if ("by" in motion) return move(diffs, motion.to, motion.by, props.wrap);
    return end(diffs, motion.to);
  };
  const act = (motion: Motion): string | null => {
    const diffs = props.diffs();
    if (motion.to === "chapter") {
      if (props.lens === "chapters") props.onChapter(motion.by);
      return null;
    }
    if (props.lens !== "files" || !diffs) return null;
    return motion.to === "definition" ? props.onDefinition() : moveIn(diffs, motion);
  };
  const onKey = (e: KeyboardEvent): boolean => {
    // Shift for G, or Option for a bracket, pressed alone keeps the motion begun.
    if (MODIFIERS.has(e.key)) return false;
    if (!props.onFiles || notMotion(e)) {
      pending.current = "";
      return false;
    }
    // A key that doesn't end the motion begun drops it and counts on its own, as Vim does with an unknown pair.
    const read = readMotion(pending.current, e.key) ?? readMotion("", e.key);
    pending.current = typeof read === "string" ? read : "";
    if (read === null) return false;
    e.preventDefault();
    // The window's hint key (f) and the lists' gg listen on the window: a key of a motion is the review's alone.
    e.stopPropagation();
    if (typeof read === "string") return true;
    const landed = act(read);
    if (landed !== null) props.onLanded(landed);
    return true;
  };
  const keys = (others: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
    if (!onKey(e)) others(e);
  };
  return { keys, shut, unfold };
}
