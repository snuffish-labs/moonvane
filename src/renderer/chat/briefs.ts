import type { ProposalCard } from "@moonvane/core/protocol";
import { useMemo, useSyncExternalStore } from "react";

/** The briefs as you edited them, by proposal, for as long as the window lives: a card you leave keeps your words. */
const edited = new Map<string, readonly string[]>();
const listeners = new Set<() => void>();

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/**
 * What each session of a proposal would start with, in its order, and how to change one. The band, the list in the turn
 * and Needs you show the same words, so what starts is what you read.
 */
export function useBriefs(card: ProposalCard): [readonly string[], (at: number, brief: string) => void] {
  const own = useMemo(() => card.sessions.map((s) => s.brief), [card]);
  const briefs = useSyncExternalStore(subscribe, () => edited.get(card.id)) ?? own;
  const set = (at: number, brief: string) => {
    edited.set(
      card.id,
      briefs.map((b, i) => (i === at ? brief : b)),
    );
    for (const fn of listeners) fn();
  };
  return [briefs, set];
}
