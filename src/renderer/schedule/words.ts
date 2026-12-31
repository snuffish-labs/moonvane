// What the window says of when a scheduled session runs (plan LD9).

import { nextOf, type Skipped, type When } from "../../shared/schedule.js";

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
export const WEEKDAYS = [1, 2, 3, 4, 5];

export type Kind = "now" | "once" | "daily" | "weekdays" | "weekly";

export function kindOf(when: When | null): Kind {
  if (!when) return "now";
  if ("at" in when) return "once";
  if (when.days.length === 7) return "daily";
  return when.days.length === 5 ? "weekdays" : "weekly";
}

export const timeOf = (at: Date) => at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** A moment's day, as you'd say it: "today", "tomorrow", "Thursday" within a week, else "12 January". */
function dayOf(at: Date, now: number): string {
  const today = new Date(now);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded: a day is 23 or 25 hours when the clocks change.
  const days = Math.round((midnight(at) - midnight(today)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  // The same weekday a week on, and a day that has passed, need the date.
  return at.toLocaleDateString("en-GB", days > 1 && days < 7 ? { weekday: "long" } : { day: "numeric", month: "long" });
}

/** "every day", "weekdays", "every Monday", "once". */
export function howOften(when: When): string {
  if ("at" in when) return "once";
  const kind = kindOf(when);
  if (kind === "daily") return "every day";
  return kind === "weekdays" ? "weekdays" : `every ${when.days.map((day) => DAYS[day]).join(" and ")}`;
}

/** "weekdays at 08:00", "once, tomorrow at 08:00": under New session's question, and what its clock is called. */
export function saysWhen(when: When, now: number): string {
  if ("at" in when) return `once, ${dayOf(new Date(when.at), now)} at ${timeOf(new Date(when.at))}`;
  const next = nextOf(when, now);
  return `${howOften(when)} at ${next === null ? when.time : timeOf(new Date(next))}`;
}

/** "Tomorrow 07:30": when a schedule runs next. */
export function saysNext(next: number, now: number): string {
  const day = dayOf(new Date(next), now);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} ${timeOf(new Date(next))}`;
}

/** "14:10", or "Thursday 14:10" when that isn't today: when the usage limit opens. */
export function saysOpens(at: number, now: number): string {
  const day = dayOf(new Date(at), now);
  return `${day === "today" ? "" : `${day} `}${timeOf(new Date(at))}`;
}

/** "Skipped today 08:00: the run before it still waited for you": why a time that passed had no run. */
export function saysSkipped({ at, waited }: Skipped, now: number): string {
  const day = dayOf(new Date(at), now);
  return `Skipped ${day} ${timeOf(new Date(at))}: the run before it still ${waited ? "waited for you" : "worked"}`;
}
