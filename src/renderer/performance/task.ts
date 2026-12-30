// What a session is asked that Improve MoonVane with Claude starts (plan PM5). The user sends it with the press, so it is
// in their words.

import type { SlowMoment, Span } from "../../shared/performance.js";
import { slowWords } from "./rows.js";

/** What the button was pressed on: a time, or a slow moment. */
export type Asked = { span: Span } | { moment: SlowMoment };

/** This much before and after a slow moment, to see what it is a change from. */
const AROUND_MS = 5 * 60_000;

/** The time that the readings are taken from. `start` is where the lanes begin. */
export function timeOf(asked: Asked, start: number, now: number): { from: number; to: number } {
  if (!("moment" in asked)) return { from: start, to: now };
  return { from: asked.moment.at - AROUND_MS, to: Math.min(asked.moment.at + AROUND_MS, now) };
}

const WHEN: Record<Span, string> = {
  "10 minutes": "in the last 10 minutes",
  Today: "today",
  "7 days": "in the last 7 days",
};

function whatOf(asked: Asked): string {
  if (!("moment" in asked))
    return `Look at what MoonVane used of my computer ${WHEN[asked.span]}, and make it use less if you can.`;
  const { where, at, ms, busyMs, doing } = asked.moment;
  const { what, why } = slowWords(asked.moment);
  const known = `It worked for ${where === "window" ? "at least " : ""}${busyMs} of those ${ms} ms${doing ? `, and what it did is written down as “${doing}”` : ""}.`;
  return `${what} at ${new Date(at).toISOString()}${why && `, ${why}`}. ${known} Find out why, and keep it from happening again if you can.`;
}

export const taskOf = (asked: Asked, readings: string): string => `${whatOf(asked)}

The readings of that time are in ${readings}, a line of JSON for every 30 seconds. docs/reference/profile.md says under "Performance" what each field is. The other files in that folder are the rest of the last seven days, to compare with.

Work in a git worktree of its own, never in this checkout: I and other sessions use it.

1. Find the cause in the code, and tell me what it is and which readings point to it before you go on. If they don't show one, say so and stop there: that is a good answer too. What my sessions run, such as a build or tests, is not MoonVane's own. Some of what MoonVane does goes on only while it is in front, which \`inFront\` says for each line.
2. Measure it before you change anything: with \`npm run perf\`, or more closely around the code it is about.
3. Fix it in a pull request, as AGENTS.md says, with the numbers before and after in its description, measured the same way.

The repository is public. In issues, pull requests, comments and commits write only numbers and kinds of processes, such as "Claude Code" or "a test runner". Never write the names, folders or commands of my other projects or sessions there, and never attach the readings.

I'm using this computer and this MoonVane meanwhile: don't stop anything you didn't start, and don't print the environment of programs that run, as it can hold keys.`;
