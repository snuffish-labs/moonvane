// The limits MoonVane holds a coordinator's sessions to (decision 0087), as main gives them to the window, and which of
// its sessions take a place or wait for one.

import { goesOnIn } from "./landing.js";

/** How far Raise for today lifts the share of the 5-hour window, in percent. */
export const RAISED_SHARE = 90;

export type Limits = {
  /** How many of the sessions a coordinator started run at a time; one marked done doesn't count. */
  sessions: number;
  /** The share of the plan's 5-hour window, in percent, from which on none of them starts, as Settings has it. */
  share: number;
  /** When you raised that share for today; null when you didn't. */
  raisedAt: number | null;
  /** How much of the window is used, in percent, and when it resets, once that is `share` or more; else null. */
  window: { used: number; resetsAt: number } | null;
};

/** The share that holds now, with today's raise. */
export const shareNow = ({ share, raisedAt }: Limits): number =>
  raisedAt === null ? share : Math.max(share, RAISED_SHARE);

/** The window while it lets no new session start; null while they may. */
export const pausedBy = (limits: Limits): Limits["window"] =>
  limits.window && limits.window.used >= shareNow(limits) ? limits.window : null;

/** Whether Raise for today would let sessions start that wait now. */
export const canRaise = (limits: Limits): boolean =>
  limits.raisedAt === null && (pausedBy(limits)?.used ?? RAISED_SHARE) < RAISED_SHARE;

type Placed = {
  id: string;
  cwd: string;
  state: string;
  startedBy?: string;
  done?: boolean;
  error?: string;
  handoff?: { at: number };
};

/**
 * The sessions coordinator `id` started that take a place: one marked done doesn't, also while it still runs, unless a
 * session you handed it to goes on in its worktree.
 */
export const openOf = <T extends Placed>(list: readonly T[], id: string): T[] =>
  list.filter((s) => s.startedBy === id && !goesOnIn(s, list).done && s.state !== "queued");

/** Those that wait for one, oldest first. One that couldn't start waits for the user instead. */
export const queueOf = <T extends Placed>(list: readonly T[], id: string): T[] =>
  list.filter((s) => s.startedBy === id && s.state === "queued" && s.error === undefined);

/** Whether there is a place for the queued session `id` of coordinator `by`, after those that wait longer. */
export const hasPlace = (list: readonly Placed[], by: string, id: string, { sessions }: Limits): boolean =>
  queueOf(list, by).findIndex((s) => s.id === id) < sessions - openOf(list, by).length;

/** The window while it alone keeps a session of coordinator `id` from starting; null while none waits for just that. */
export function heldByWindow(list: readonly Placed[], id: string, limits: Limits): Limits["window"] {
  const [first] = queueOf(list, id);
  return first && hasPlace(list, id, first.id, limits) ? pausedBy(limits) : null;
}
