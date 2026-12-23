// Who wrote a message that stands where yours do but isn't yours (decision 0073). Pure.

import { SAID_FLAG, type SaidBy } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { clockTime } from "../clock.js";

/** What woke a coordinator: the first thing that happened, when, and how many more there were. */
export type Wake = NonNullable<SaidBy["wake"]>;

/** Who wrote it; undefined for a message of yours. */
export const saidBy = (m: UIMessage): SaidBy | undefined => m.metadata?.[SAID_FLAG] as SaidBy | undefined;

export const writerName = (by: SaidBy): string => (by.who === "coordinator" ? "Coordinator" : "MoonVane");

/** `Coordinator · brief`, `MoonVane woke it`. */
export const signature = (by: SaidBy): string => (by.wake ? "MoonVane woke it" : `${writerName(by)} · ${by.label}`);

/** `08:58 · #42 ended a turn`. */
export const wakeWords = ({ at, headline }: Wake, now: number): string => `${clockTime(at, now)} · ${headline}`;

/** `and 2 more`; "" for none. */
export const moreWords = ({ more }: Wake): string => (more > 0 ? `and ${more} more` : "");

/** What of yours a coordinator sent it under: `Your word: “#42 goes first”`. */
export const wordLine = (word: string): string => `Your word: “${word}”`;
