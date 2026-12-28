import type { ProposalCard } from "@moonvane/core/protocol";
import { useMemo, useSyncExternalStore } from "react";

/** The briefs as you edited them, by proposal, for as long as the window lives: a card you leave keeps your words. */
const edited = new Map<string, readonly string[]>();
/** The pictures you took from each session of a proposal, kept as the briefs are. */
const leftOut = new Map<string, readonly (readonly number[])[]>();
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

/**
 * The pictures you took from each session of a proposal, in its order, and how to take one more. Shared as the briefs
 * are, and apart from them, so a brief you change after that brings none back.
 */
export function useLeftOut(card: ProposalCard): [readonly (readonly number[])[], (at: number, image: number) => void] {
  const none = useMemo(() => card.sessions.map((): number[] => []), [card]);
  const left = useSyncExternalStore(subscribe, () => leftOut.get(card.id)) ?? none;
  const leave = (at: number, image: number) => {
    leftOut.set(
      card.id,
      left.map((images, i) => (i === at ? [...images, image] : images)),
    );
    for (const fn of listeners) fn();
  };
  return [left, leave];
}
