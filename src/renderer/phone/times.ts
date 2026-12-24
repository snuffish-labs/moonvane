import type { PhoneRow } from "../../shared/phone.js";
import { clock } from "../clock.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** "now", "4 min", "2 h", "3 d". */
export function lasted(ms: number): string {
  if (ms < MINUTE) return "now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  return ms < 24 * HOUR ? `${Math.floor(ms / HOUR)} h` : `${Math.floor(ms / (24 * HOUR))} d`;
}

/** How long something waits or works, else when something last happened in it. */
export function when({ ring, at }: Pick<PhoneRow, "ring" | "at">, now: number): string {
  if (at === null) return "";
  if (ring === "waiting" || ring === "working") return lasted(now - at);
  const { time, day } = clock(at, now);
  return day || time;
}
