// What a server does without you: how many sessions work at once, for how long, and how much of the plan they may use.

import { isObject } from "../json-file.js";
import type { RateLimit } from "../protocol.js";

export type ServerLimits = {
  /** How many sessions work at the same time before one that starts waits; null for no limit. */
  atOnce: number | null;
  /** For how many hours they go on with nobody looking; null for always. */
  hours: number | null;
  /** The share of the plan's 5-hour limit, in percent, from which nothing new starts. */
  plan: number;
};

/** What holds until you choose. */
export const LIMITS: ServerLimits = { atOnce: 3, hours: 8, plan: 80 };

/**
 * Why a new session doesn't begin yet: as many as may work do, the plan is used up to where you said, or an update waits
 * for those that work.
 */
export const HELD_BACK = ["others", "plan", "update"] as const;
export type HeldBack = (typeof HELD_BACK)[number];

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;
const isCountOrNone = (value: unknown): value is number | null => value === null || isCount(value);

/** The limits in `value`, which may be some of them; null when one of them is none. */
export function limitsIn(value: unknown): Partial<ServerLimits> | null {
  if (!isObject(value)) return null;
  const { atOnce, hours, plan } = value;
  if (atOnce !== undefined && !isCountOrNone(atOnce)) return null;
  if (hours !== undefined && !isCountOrNone(hours)) return null;
  if (plan !== undefined && !(isCount(plan) && plan <= 100)) return null;
  return {
    ...(atOnce !== undefined && { atOnce }),
    ...(hours !== undefined && { hours }),
    ...(plan !== undefined && { plan }),
  };
}

/** Until when the plan's 5-hour limit is used up to `plan` percent, in ms since the epoch; null when it isn't. */
export function planFullUntil(readings: readonly RateLimit[], plan: number, now: number): number | null {
  const reading = readings.find(({ window }) => window === "five_hour");
  // Without the time of its reset nothing would say when it is over: only a session that works gets a newer one.
  if (!reading?.resetsAt) return null;
  const used = reading.status === "rejected" ? 100 : (reading.utilization ?? 0);
  const until = reading.resetsAt * 1000;
  return used >= plan && until > now ? until : null;
}

/** Which alerts a server sends to paired phones. */
export type ServerAlerts = {
  /** A session waits for your answer. */
  sessions: boolean;
  /** The server itself needs you (disk, sign-in, restart). */
  server: boolean;
};

/** Both on until you choose. */
export const ALERTS: ServerAlerts = { sessions: true, server: true };

/** The alert choices in `value`, which may be some of them; null when one of them isn't a boolean. */
export function alertsIn(value: unknown): Partial<ServerAlerts> | null {
  if (!isObject(value)) return null;
  const { sessions, server } = value;
  if (sessions !== undefined && typeof sessions !== "boolean") return null;
  if (server !== undefined && typeof server !== "boolean") return null;
  return {
    ...(sessions !== undefined && { sessions }),
    ...(server !== undefined && { server }),
  };
}
