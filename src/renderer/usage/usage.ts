// What the sidebar foot's usage meters and their popover show (plan M2 "Cost and usage"): the account's plan windows, read
// from every session's latest rate-limit reports, and what each session has spent.

import type { RateLimit, UsageInfo } from "@moonvane/core/protocol";

/** The plan windows the sidebar foot shows, by the SDK's rateLimitType names. */
export const PLAN_WINDOWS = [
  { window: "five_hour", label: "5-hour", short: "5h limit" },
  { window: "seven_day", label: "Weekly", short: "week" },
] as const;

/**
 * The account's reading of one plan window. Every session reports on the same account, so the reading for the latest
 * window wins (the latest reset), and within one window the highest use, which only grows until it resets. A reading
 * whose reset has passed is out of date, so there is none until a session reports again.
 */
export function planReading(usages: readonly UsageInfo[], window: string, now: number): RateLimit | null {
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
  return (a.utilization ?? -1) > (b.utilization ?? -1);
}

/** "42%", or a dash with no reading. */
export const percent = (r: RateLimit | null) => (r?.utilization == null ? "—" : `${r.utilization}%`);

/** "in 2h 10m", "in 3d 4h", "in 12m": how long until a window resets, from its unix seconds. */
export function resetsIn(resetsAt: number, now: number): string {
  const minutes = Math.max(1, Math.ceil((resetsAt * 1000 - now) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `in ${days}d ${hours}h`;
  if (hours > 0) return `in ${hours}h ${minutes % 60}m`;
  return `in ${minutes}m`;
}

/** A session's tokens, every kind counted, as "12.3k". */
export function tokenCount(usage: UsageInfo): string {
  const { input, output, cacheRead, cacheWrite } = usage.tokens;
  const n = input + output + cacheRead + cacheWrite;
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** The local midnight a moment's day began at. */
export function dayStart(at: number): number {
  return new Date(at).setHours(0, 0, 0, 0);
}

/** "Today", "Yesterday", or the weekday, for a local date "2026-12-16" from main's spend file. */
export function dayLabel(day: string, now: number): string {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const daysAgo = Math.round((dayStart(now) - date.getTime()) / 86_400_000);
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long" });
}

/** What each rate-limit window is called in the limit banner, by the SDK's rateLimitType names. */
const LIMIT_NAMES: Record<string, string> = {
  five_hour: "5-hour limit",
  seven_day: "weekly limit",
  seven_day_opus: "weekly Opus limit",
  seven_day_sonnet: "weekly Sonnet limit",
};

/**
 * The plan limit sessions are paused by, if any: a window the plan refused, not yet reset. With several, the one that
 * resets last, since sessions pause until then.
 */
export function limitReached(
  usages: readonly UsageInfo[],
  now: number,
): { name: string; resetsAt: number | null } | null {
  // An unknown reset counts as the latest: nothing says when the pause ends.
  const end = (r: RateLimit) => r.resetsAt ?? Number.POSITIVE_INFINITY;
  const refused = usages.flatMap((u) => u.rateLimits).filter((r) => r.status === "rejected" && end(r) * 1000 > now);
  const hit = refused.reduce<RateLimit | null>((last, r) => (!last || end(r) > end(last) ? r : last), null);
  return hit && { name: LIMIT_NAMES[hit.window] ?? "usage limit", resetsAt: hit.resetsAt };
}

/**
 * How a window's meter reads: the plan's own status, or a warning once its use reaches the user's threshold (Settings,
 * Needs you & alerts; null is off).
 */
export function meterStatus(reading: RateLimit | null, warnAt: number | null): RateLimit["status"] | undefined {
  if (!reading) return undefined;
  const past = warnAt !== null && reading.utilization !== null && reading.utilization >= warnAt;
  return reading.status === "allowed" && past ? "allowed_warning" : reading.status;
}
