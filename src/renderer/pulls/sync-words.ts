import type { Inbox } from "@moonvane/azure-devops/protocol";
import { clockTime } from "../chat/turn.js";
import { ageOf } from "../window/sessions.js";

/**
 * How fresh the list is: "synced just now" or "synced 5m ago", and for the last run's list (plan PL10) "from 17:42
 * yesterday, reading now" until this run's first sync, without "reading now" once that failed.
 */
export function syncWords(inbox: Extract<Inbox, { state: "synced" }>, now: number): string {
  const at = Date.parse(inbox.at);
  if (inbox.kept) return `from ${clockTime(at, now)}${inbox.error === null ? ", reading now" : ""}`;
  const age = ageOf(Math.max(0, now - at));
  return age === "now" ? "synced just now" : `synced ${age} ago`;
}
