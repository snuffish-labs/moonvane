/** `17:06`: in 24 hours whatever the computer is set to, as every time in MoonVane. */
export const timeOfDay = (at: Date): string => at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** The time of day, and `yesterday` or the date when it wasn't today. */
export function clock(at: number, now: number): { time: string; day: string } {
  const then = new Date(at);
  const time = timeOfDay(then);
  const today = new Date(now);
  if (then.toDateString() === today.toDateString()) return { time, day: "" };
  today.setDate(today.getDate() - 1);
  if (then.toDateString() === today.toDateString()) return { time, day: "yesterday" };
  return { time, day: then.toLocaleDateString([], { day: "numeric", month: "short" }) };
}

/** `10:19`, `17:06 yesterday`, `09:15, 3 Dec`. */
export function clockTime(at: number, now: number): string {
  const { time, day } = clock(at, now);
  if (!day) return time;
  return day === "yesterday" ? `${time} ${day}` : `${time}, ${day}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long a session has been in its state, as the row's second line shows it: "now", "2m", "3h", "1d". */
export function ageOf(ms: number): string {
  if (ms < MINUTE) return "now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  return `${Math.floor(ms / DAY)}d`;
}

/** "just now", "12 min ago", "3h ago". */
export function agoOf(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  return minutes < 60 ? `${minutes} min ago` : `${ageOf(ms)} ago`;
}
