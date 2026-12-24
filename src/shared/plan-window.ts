// The account's reading of a plan window (plan M2 "Cost and usage"): the window's meters and main's limits (decision 0087)
// go by the same rule.

import type { RateLimit } from "@moonvane/core/protocol";

/**
 * The account's reading of one plan window. Every session reports on the same account, so the reading for the latest
 * window wins (the latest reset), and within one window the highest use, which only grows until it resets. A reading
 * whose reset has passed is out of date, so there is none until a session reports again.
 */
export function planReading(
  usages: readonly { rateLimits: readonly RateLimit[] }[],
  window: string,
  now: number,
): RateLimit | null {
  let best: RateLimit | null = null;
  for (const u of usages) {
    for (const r of u.rateLimits) {
      if (r.window === window && (!best || newer(r, best))) best = r;
    }
  }
  if (best?.resetsAt != null && best.resetsAt * 1000 <= now) return null;
  return best;
}

function newer(a: RateLimit, b: RateLimit): boolean {
  if ((a.resetsAt ?? 0) !== (b.resetsAt ?? 0)) return (a.resetsAt ?? 0) > (b.resetsAt ?? 0);
  return usedOf(a) > usedOf(b);
}

/** A refused window is used up, also when it doesn't say how much. */
export const usedOf = ({ status, utilization }: RateLimit): number =>
  status === "rejected" ? 100 : (utilization ?? -1);
