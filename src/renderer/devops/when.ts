import { ageOf } from "../window/sessions.js";

export const ageSince = (iso: string, now: number) => ageOf(Math.max(0, now - Date.parse(iso)));

/** When something happened, in words: "just now", "4d ago". */
export function agoSince(iso: string, now: number): string {
  const age = ageSince(iso, now);
  return age === "now" ? "just now" : `${age} ago`;
}
