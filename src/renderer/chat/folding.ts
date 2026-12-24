// Which turns of the chat stand in full, and when an older one folds to a row.

import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { foldTurn } from "./motion.js";

/** `must`: stands since it is the newest or still runs. `kept`: older, but you opened it or were in it. */
type Stands = ReadonlyMap<string, "must" | "kept">;

export const turnIn = (log: Element | null, id: string) =>
  [...(log?.querySelectorAll<HTMLElement>("[data-turn]") ?? [])].find((t) => t.dataset.turn === id) ?? null;

/** Whether you have text of the turn selected, or the focus in it or in a dialog, which may be one of its own. */
function inUse(turn: Element | null): boolean {
  if (!turn) return false;
  const selection = document.getSelection();
  const at = document.activeElement;
  const selected = selection !== null && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(turn);
  return selected || turn.contains(at) || Boolean(at?.closest('[role="dialog"]'));
}

function inView(turn: Element | null, log: Element | null): boolean {
  if (!turn || !log) return false;
  const [t, l] = [turn.getBoundingClientRect(), log.getBoundingClientRect()];
  return t.bottom > l.top && t.top < l.bottom;
}

/** The turns that stand once `must` has changed: each that no longer has to folds, unless `keeps` says you are in it. */
function settle(stands: Stands, must: readonly string[], keeps: (id: string) => boolean): Stands {
  const left = [...stands].filter(([id, why]) => why === "must" && !must.includes(id)).map(([id]) => id);
  const came = must.filter((id) => !stands.has(id));
  if (left.length === 0 && came.length === 0) return stands;
  const next = new Map(stands);
  for (const id of came) next.set(id, "must");
  for (const id of left) {
    if (keeps(id)) next.set(id, "kept");
    else next.delete(id);
  }
  return next;
}

interface FoldingProps {
  log: RefObject<HTMLElement | null>;
  /** The ids of the turns that can't fold: the newest, the one that runs, and one with a subagent still running. */
  must: readonly string[];
  /** How many messages you have sent yourself, not counting those that waited in the queue. */
  sent: number;
  /** The newest turn is a reply or a click of yours on a surface, which never waits in the queue. */
  replied: boolean;
  /** The log is at its bottom, following what comes. */
  pinned: RefObject<boolean>;
}

/**
 * An older turn stands folded. The one that was the newest folds as your next message goes in, unless you are in it: it
 * has your selection or focus, or you have scrolled up in it and the message went in by itself, out of the queue.
 * `opened` counts how often you opened or folded one.
 */
export function useFolding({ log, must, sent, replied, pinned }: FoldingProps) {
  const [stands, setStands] = useState<Stands>(() => new Map(must.map((id) => [id, "must"])));
  const [opened, setOpened] = useState(0);
  const newest = must.at(-1);
  const last = useRef({ newest, sent });
  const key = must.join("\n");

  // Before the paint, so a turn that folds is never seen in full under your new message.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is `must` by value, which is a new list each render.
  useLayoutEffect(() => {
    const before = last.current.newest;
    const isNew = newest !== before;
    const yours = isNew && (replied || sent !== last.current.sent);
    if (isNew) last.current = { newest, sent };
    const keeps = (id: string) => {
      const turn = turnIn(log.current, id);
      if (inUse(turn)) return true;
      return !yours && !pinned.current && inView(turn, log.current);
    };
    const next = settle(stands, must, keeps);
    setStands(next);
    // Not one that folds later, as its subagent ends: the new turn doesn't stand right under that one.
    const folds = isNew && before !== undefined && !next.has(before);
    const turn = folds ? turnIn(log.current, before) : null;
    if (turn && log.current) foldTurn(turn, log.current);
    // You go to the message you just sent, wherever you were reading.
    if (yours) pinned.current = true;
  }, [key, sent]);

  const toggle = useCallback((id: string) => {
    setStands((now) => {
      const next = new Map(now);
      if (!next.delete(id)) next.set(id, "kept");
      return next;
    });
    setOpened((n) => n + 1);
  }, []);
  return { stands: (id: string) => must.includes(id) || stands.has(id), toggle, opened };
}
