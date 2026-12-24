// What the window says while the plan's 5-hour window holds new sessions back, and once you raised that for today (plan
// CO10, boards CO-limit and CO-limit-raised).

import { canRaise, heldByWindow, type Limits, pausedBy, queueOf, shareNow } from "../../shared/limits.js";
import { shortName } from "../../shared/session-name.js";
import { clockTime } from "../clock.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { nameOf } from "../window/sessions.js";
import { startedBy } from "./overview-words.js";

/** What stands under a coordinator's turn; `raise` when Raise for today would let its sessions start. */
export type LimitNotice = { title: string; text: string; raise: boolean };

/** What coordinator `id`'s sessions wait for or got from a raise; null while the window alone keeps none waiting. */
export function limitNotice(
  limits: Limits | null,
  id: string,
  sessions: readonly SessionSnapshot[],
  now: number,
): LimitNotice | null {
  if (!limits) return null;
  const infos = sessions.map((s) => s.info);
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
    .filter((s) => startedAt(s) >= raisedAt)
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
