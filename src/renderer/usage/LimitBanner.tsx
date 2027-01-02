// The banner across the window when the plan refuses a usage window (plan M2 "Cost and usage" U2): sessions pause
// until it resets, and what still works is said, so a paused session doesn't read as a broken app.

import type { UsageInfo } from "@moonvane/core/protocol";
import { timeOfDay } from "../clock.js";
import { limitReached, resetsIn } from "./usage.js";

/** "14:30", or "Fri 14:30" when it isn't today. */
function clock(resetsAt: number, now: number): string {
  const at = new Date(resetsAt * 1000);
  const time = timeOfDay(at);
  if (at.toDateString() === new Date(now).toDateString()) return time;
  return `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

export function LimitBanner({
  usages,
  now,
  rateLimits = true,
  scopeProvider = false,
}: {
  usages: readonly UsageInfo[];
  now: number;
  rateLimits?: boolean;
  /** True when another provider is active or default, so the banner clarifies that only Claude sessions pause. */
  scopeProvider?: boolean;
}) {
  if (!rateLimits) return null;
  const hit = limitReached(usages, now);
  if (!hit) return null;
  const until =
    hit.resetsAt === null ? "until it resets" : `until ${clock(hit.resetsAt, now)} (${resetsIn(hit.resetsAt, now)})`;
  return (
    <p className="kd-limit-banner" role="status">
      <strong>You've reached your {scopeProvider ? `Claude ${hit.name}` : hit.name}.</strong>{" "}
      {scopeProvider ? "Claude sessions" : "Sessions"} pause {until}. Reading, reviewing and answering still work.
    </p>
  );
}
