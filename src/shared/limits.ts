// The limits MoonVane holds a coordinator's sessions to (decision 0087), as main gives them to the window.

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
