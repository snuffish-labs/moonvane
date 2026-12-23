/** The time of day, and `yesterday` or the date when it wasn't today. */
export function clock(at: number, now: number): { time: string; day: string } {
  const then = new Date(at);
  const time = then.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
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
