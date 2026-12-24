import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { typing } from "../keys.js";
import { end, type Fold, fold, type Kind, move } from "../review/move.js";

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

/** A key no motion reads: with ⌘ or Ctrl, typed in a field, or in a sheet over the review, which keeps its keys. */
function notMotion(e: KeyboardEvent): boolean {
  // Some Mac layouts (Swerty) type [ and ] with Option.
  const other = e.metaKey || e.ctrlKey || (e.altKey && !"[]".includes(e.key));
  // The peek is no sheet: gd there goes on to the line's next name.
  return other || typing(e.target) || (e.target as Element).closest('[role="dialog"]:not(.kd-peek)') !== null;
}

/**
 * The review's motions, read from its keys on Files: the moves and folds over the diffs, and ]] and [[ through the
 * chapters. `keys` puts them before the review's other keys, which get every key that ends no motion; `shut` is the
 * hunks zc folded, by file.
 */
export function useMotions(props: {
  diffs: () => HTMLElement | null;
  /** Which diff is loaded: another push range or head has other hunks, so the folds start over. */
  diff: string;
  /** Whether the review shows its Files tab, where the motions act; elsewhere, as in Threads, [ and ] are not theirs. */
  onFiles: boolean;
  wrap: boolean;
  /** ]] and [[: opens another chapter, and says which. */
  onChapter: (by: 1 | -1) => string;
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
    if (motion.to === "chapter") return props.onChapter(motion.by);
    const diffs = props.diffs();
    if (!diffs) return null;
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
