// Who wrote a message that stands where yours do but isn't yours (decision 0073). Pure.

import { SAID_FLAG, type SaidBy, type StartedAgain } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { clockTime } from "../clock.js";

/** What woke a coordinator: the first thing that happened, when, and how many more there were. */
export type Wake = NonNullable<SaidBy["wake"]>;

/** Who wrote it; undefined for a message of yours. */
export const saidBy = (m: UIMessage): SaidBy | undefined => m.metadata?.[SAID_FLAG] as SaidBy | undefined;

export const writerName = (by: SaidBy): string => (by.who === "coordinator" ? "Coordinator" : "MoonVane");

/**
 * `Coordinator · brief`, `MoonVane woke it`; `MoonVane` alone where `againWords` say the rest. A message you took back
 * was the coordinator's, though MoonVane says so.
 */
export function signature(by: SaidBy): string {
  if (by.takenBack !== undefined) return `Coordinator · taken back at ${clockTime(by.takenBack, Date.now())}`;
  if (by.answered !== undefined) return `Coordinator · your answer at ${clockTime(by.answered, Date.now())}`;
  if (by.wake) return "MoonVane woke it";
  return by.again ? writerName(by) : `${writerName(by)} · ${by.label}`;
}

/** `You started it again at 13:47`, what MoonVane told a session of a coordinator's, or before a wake. */
export const againWords = ({ at }: StartedAgain, now: number): string =>
  `You started it again at ${clockTime(at, now)}`;

/** `08:58 · #42 ended a turn`; `08:05 · MoonVane opened. It was closed at 17:40 yesterday` after a quit. */
export const wakeWords = ({ at, headline, closedAt }: Wake, now: number): string =>
  `${clockTime(at, now)} · ${headline}${closedAt === undefined ? "" : `. It was closed at ${clockTime(closedAt, now)}`}`;

/** `and 2 more`; "" for none. */
export const moreWords = ({ more }: Wake): string => (more > 0 ? `and ${more} more` : "");

/** A rule inside a sentence: `go on after a restart`. A first word such as I, API or #42 stays as it is. */
const inSentence = (rule: string): string =>
  /^\p{Lu}(?:\p{Ll}|\s)/u.test(rule) && !/^I\s/.test(rule) ? rule.charAt(0).toLowerCase() + rule.slice(1) : rule;

/** What of yours a coordinator sent it under: `Your word: “#42 goes first”`, `Standing rule: go on after a restart`. */
export const wordLine = (word: string, rule: boolean): string =>
  rule ? `Standing rule: ${inSentence(word)}` : `Your word: “${word}”`;

/** The same for what you answered it at `at`: `Your answer at 13:22: “#42 first”`. */
export const answerLine = (word: string, at: number, now: number): string =>
  `Your answer at ${clockTime(at, now)}: “${word}”`;
