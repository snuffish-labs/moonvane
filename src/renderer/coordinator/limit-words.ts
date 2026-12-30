// What the window says while the day's dollars or the plan's 5-hour window hold a coordinator back, and once you raised
// the window's share for today (plan CO10, boards CO-limit and CO-limit-raised).

import { canRaise, heldByWindow, type Limits, pausedBy, queueOf, shareNow, spentUpBy } from "../../shared/limits.js";
import { shortName } from "../../shared/session-name.js";
import { clockTime } from "../clock.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { nameOf } from "../window/sessions.js";
import { startedBy } from "./overview-words.js";

/** What stands under a coordinator's turn; `raise` when Raise for today would let its sessions start. */
export type LimitNotice = { title: string; text: string; raise: boolean };

/**
 * What holds coordinator `id` back, or what its sessions got from a raise; null while nothing does. The day's dollars
 * keep it asleep too, so they are told though none of its sessions waits.
 */
export function limitNotice(
  limits: Limits | null,
  id: string,
  sessions: readonly SessionSnapshot[],
  now: number,
): LimitNotice | null {
  if (!limits) return null;
  const infos = sessions.map((s) => s.info);
  const spent = spentUpBy(infos, id, limits);
  if (spent !== null)
    return {
      title: "Paused.",
      text: `The coordinator and its sessions spent $${spent} today. No new sessions, and nothing wakes it, until midnight. The running ones go on, and it answers what you write. To go on today, raise Dollars per day in Settings.`,
      raise: false,
    };
  if (pausedBy(limits)) {
    const paused = heldByWindow(infos, id, limits);
    if (!paused) return null;
    const until = clockTime(paused.resetsAt, now);
    return {
      title: "Paused.",
      text: `The 5-hour window is at ${paused.used}%. No new sessions until it resets at ${until}. The running ones go on.`,
      raise: canRaise(limits),
    };
  }
  const { raisedAt, window } = limits;
  if (raisedAt === null || window === null) return null;
  const startedAt = ({ info }: SessionSnapshot) => (info.state === "queued" ? 0 : (info.begunAt ?? 0));
  const started = startedBy(sessions, id)
    .filter((s) => s.info.workLink === undefined && startedAt(s) >= raisedAt)
    .toSorted((a, b) => startedAt(a) - startedAt(b));
  const [first] = started;
  if (!first && queueOf(infos, id).length === 0) return null;
  const more = started.length > 1 ? `, and ${started.length - 1} more since` : "";
  const went = first ? ` ${shortName(nameOf(first.info))} started at ${clockTime(startedAt(first), now)}${more}.` : "";
  return {
    title: "Raised for today.",
    text: `New sessions may start until the 5-hour window is at ${shareNow(limits)}%.${went}`,
    raise: false,
  };
}

/** Until when coordinator `id` sleeps, after "Asleep since 14:09, until". */
export const wakesAt = (limits: Limits | null, id: string, sessions: readonly SessionSnapshot[]): string =>
  limits &&
  spentUpBy(
    sessions.map((s) => s.info),
    id,
    limits,
  ) !== null
    ? "midnight, or you write"
    : "something happens";
