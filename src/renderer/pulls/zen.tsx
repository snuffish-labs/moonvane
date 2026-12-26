// Zen mode in a teammate's pull request's review (plan RX19, decision 0040; board *Zen mode, motions and the key
// panel*): the window's sidebar, the walkthrough, the context rail and the tabs hide, and the header keeps one line.

import type { Chapter } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { typing } from "../keys.js";
import { isGenerated } from "../review/generated.js";
import { isViewed, type Viewed } from "../review/viewed.js";
import { TOGGLE_ZEN } from "./count.js";

// Kept per pull request while the app runs, as viewed marks are, but not across launches.
const zenPulls = new Set<string>();

/** ⇧Z, with no ⌘, Ctrl or ⌥, and not typed into a text field. */
const isZenKey = (e: KeyboardEvent) =>
  e.key === "Z" && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target);

/** What zen mode hides, or shows again in the full header's place. */
const HIDES = ".kd-pull-head, .kd-pull-tabs, .kd-pull-walk, .kd-pull-rail, .kd-review-divider";

/** Esc alone, which leaves zen before it leaves the review. */
const isEsc = (e: KeyboardEvent) => e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;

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

/**
 * The review `key`'s zen mode: ⇧Z and Space z toggle it, Esc leaves it. In a window below 960px (`narrow`) the review
 * is one column already, so it does nothing. A narrow pane still has it: zen hides the sidebar, which widens the pane. `refocus` gives the review the focus when what had it hides; `active` is
 * whether this is the review the window's keys act on.
 */
export function useZen(key: string, narrow: boolean, active: boolean, refocus: () => void) {
  const [on, setOn] = useState(() => zenPulls.has(key));
  const zen = on && !narrow;
  const set = (next: boolean) => {
    if (next) zenPulls.add(key);
    else zenPulls.delete(key);
    setOn(next);
  };
  const toggle = () => {
    if (narrow) return;
    // Only what is about to hide gives the focus back to the review: focusing it again from a key would ring it.
    const hiding = document.activeElement?.closest(HIDES);
    set(!on);
    if (hiding) refocus();
  };
  // Space z comes from the window's leader as an event; the listener reads the latest toggle through a ref.
  const latest = useRef(toggle);
  latest.current = toggle;
  useEffect(() => {
    if (!active) return;
    const onZen = () => latest.current();
    window.addEventListener(TOGGLE_ZEN, onZen);
    return () => window.removeEventListener(TOGGLE_ZEN, onZen);
  }, [active]);
  /** Takes ⇧Z, and Esc while in zen; whether it took the key. */
  const onKey = (e: KeyboardEvent): boolean => {
    if (!isZenKey(e) && !(zen && isEsc(e) && !typing(e.target))) return false;
    e.preventDefault();
    toggle();
    return true;
  };
  return {
    on: zen,
    toggle,
    leave: () => set(false),
    /** Puts zen's keys before the review's others, which get every key zen doesn't take. */
    keys: (others: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
      if (!onKey(e)) others(e);
    },
    /** What shows only out of zen mode. */
    outside: (node: ReactNode): ReactNode => (zen ? null : node),
  };
}

/** The review's header in zen mode: the pull request's id and title, how far through it you are, and the way out. */
export function ZenHead(props: {
  zen: boolean;
  id: number;
  title: string;
  /** The pull request's files, once read. */
  files: FileDiff[] | null;
  viewed: Viewed;
  chapters: Chapter[] | null;
  /** The open chapter, by index. */
  at: number;
  onLeave: () => void;
}) {
  const { zen, id, title, viewed, chapters, at, onLeave } = props;
  if (!zen) return null;
  // Generated files count in neither, as in the full header's progress (decision 0037).
  const files = props.files?.filter((f) => !isGenerated(f));
  const where = [
    "zen",
    files && `${files.filter((f) => isViewed(viewed, f)).length} of ${files.length} viewed`,
    chapters && `chapter ${at + 1}/${chapters.length}`,
  ];
  return (
    <header className="kd-review-bar kd-pull-head">
      <span className="kd-pull-id">!{id}</span>
      <h2 className="kd-pull-title">{title}</h2>
      <span className="kd-pull-zen">{where.filter(Boolean).join(" · ")}</span>
      <Button variant="quiet" kbd="⇧Z" onClick={onLeave}>
        Leave zen
      </Button>
    </header>
  );
}
