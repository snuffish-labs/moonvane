// The limits MoonVane holds a coordinator's sessions to (decision 0087), as main gives them to the window, and which of
// its sessions take a place or wait for one.

import { capabilitiesFor, type ProviderId } from "@moonvane/core/protocol";
import { worksOf } from "./landing.js";

/** How far Raise for today lifts the share of the 5-hour window, in percent. */
export const RAISED_SHARE = 90;

export type Limits = {
  /** How many of the sessions a coordinator started run at a time; one marked done doesn't count. */
  sessions: number;
  /** After how many turns a coordinator can't write to a session of its own any more. */
  turns: number;
  /** What a coordinator and its sessions may cost in a day; from there on none starts, and nothing wakes it. */
  dollars: number;
  /** What each coordinator at `dollars` or more spent today with its sessions, in whole ones, by its `link`. */
  spentUp: Record<string, number>;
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
  link?: string;
  cwd: string;
  provider?: ProviderId;
  state: string;
  startedBy?: string;
  done?: boolean;
  finished?: boolean;
  error?: string;
  handoff?: { at: number };
};

/**
 * The sessions coordinator `id` started that take a place: one marked done doesn't, also while it still runs, nor one
 * whose work is finished and only has to be committed, unless a session you handed it to goes on in its worktree.
 */
export const openOf = <T extends Placed>(list: readonly T[], id: string): T[] =>
  worksOf(list, id).filter((s) => !s.done && !s.finished && s.state !== "queued");

/** Those that wait for one, oldest first. One that couldn't start waits for the user instead. */
export const queueOf = <T extends Placed>(list: readonly T[], id: string): T[] =>
  list.filter((s) => s.startedBy === id && s.state === "queued" && s.error === undefined);

/** The session a coordinator started in `cwd`, whose work the others there go on with. */
export const startedAt = <T extends Placed>(list: readonly T[], cwd: string): T | undefined =>
  list.find((s) => s.cwd === cwd && s.startedBy !== undefined && s.state !== "queued");

/**
 * The coordinator that session `id` costs its dollars: itself, or the one that started it or the session whose work it
 * goes on with in that one's worktree.
 */
export function costs<T extends Placed & { coordinator?: unknown }>(list: readonly T[], id: string): T | undefined {
  const session = list.find((s) => s.id === id);
  if (!session || session.coordinator) return session;
  const by = session.startedBy ?? startedAt(list, session.cwd)?.startedBy;
  return list.find((s) => s.id === by);
}

/** What coordinator `id` and its sessions spent today, once that is all they may; null before that. */
export const spentUpBy = (list: readonly Placed[], id: string, { spentUp }: Limits): number | null =>
  spentUp[list.find((s) => s.id === id)?.link ?? ""] ?? null;

/** Whether there is a place for the queued session `id` of coordinator `by`, after those that wait longer. */
export const hasPlace = (list: readonly Placed[], by: string, id: string, { sessions }: Limits): boolean =>
  queueOf(list, by).findIndex((s) => s.id === id) < sessions - openOf(list, by).length;

export type Wait =
  { for: "place" } | { for: "day"; spent: number } | { for: "window"; window: NonNullable<Limits["window"]> };

/**
 * What the queued session `id` of coordinator `by` waits for, in the one order everything says it in: a place, whose
 * end no clock tells, then the day's dollars, which a raise of the window's share doesn't lift, then the window. Where
 * there is room for one, that is the first.
 */
export function waitsFor(list: readonly Placed[], by: string, id: string, limits: Limits): Wait[] {
  const spent = spentUpBy(list, by, limits);
  const coord = list.find((s) => s.id === by);
  const window = capabilitiesFor(coord?.provider ?? "claude").rateLimits ? pausedBy(limits) : null;
  return [
    ...(hasPlace(list, by, id, limits) ? [] : [{ for: "place" } as const]),
    ...(spent === null ? [] : [{ for: "day", spent } as const]),
    ...(window ? [{ for: "window", window } as const] : []),
  ];
}

/** The window while it alone keeps a session of coordinator `id` from starting; null while none waits for just that. */
export function heldByWindow(list: readonly Placed[], id: string, limits: Limits): Limits["window"] {
  const [first] = queueOf(list, id);
  const [wait] = first ? waitsFor(list, id, first.id, limits) : [];
  return wait?.for === "window" ? wait.window : null;
}

/** Whether a session ran as many turns as its coordinator may write to it in. */
export const atItsLimit = ({ turns = 0 }: { turns?: number }, limits: Limits): boolean => turns >= limits.turns;
