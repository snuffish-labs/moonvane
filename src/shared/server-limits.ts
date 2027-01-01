// What you can limit a server to, and how that is said, in the server's own command and in the window.

import type { HeldBack, ServerLimits } from "@moonvane/core/server-control";

/** Those to step through or pick from. Any other number can be typed. */
export const LIMIT_CHOICES = {
  atOnce: [1, 2, 3, 4, 6, null],
  hours: [2, 8, 24, null],
  plan: [60, 80, 90, 100],
} as const satisfies { [Limit in keyof ServerLimits]: readonly ServerLimits[Limit][] };

const several = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What each limit does, in a sentence. */
export const LIMIT_SAYS: { [Limit in keyof ServerLimits]: (to: ServerLimits[Limit]) => string } = {
  atOnce: (n) =>
    n === null
      ? "Any number of sessions work at the same time."
      : `${several(n, "session")} may work at the same time. One more waits until another is idle.`,
  hours: (n) =>
    n === null
      ? "They go on without you for as long as it takes."
      : `They go on without you for ${several(n, "hour")}, and then pause until you look.`,
  plan: (percent) => `Nothing new starts once ${percent}% of the plan's 5-hour limit is used.`,
};

/** Why a session that was started does nothing yet. */
export const HELD_SAYS: Record<HeldBack, string> = {
  others: "Waits until another is idle",
  plan: "Waits for the plan's limit",
  update: "Waits for the server's update",
};
