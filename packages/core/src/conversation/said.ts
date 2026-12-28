// Who wrote the messages MoonVane says to a session (decision 0073). Claude Code's transcript doesn't keep it, so each
// one is kept here by its message id, for when the session is opened again.

import { appendFileSync, chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { type SaidBy, saidByOf } from "../protocol.js";
import { readJsonl } from "../runtime/session-store.js";

const saidFile = () => join(homedir(), ".moonvane", "said.jsonl");

/** Who wrote it, inside a sentence. */
export const writerOf = (by: SaidBy): string => (by.who === "coordinator" ? "the coordinator" : "MoonVane");

/** With its own quotation marks made plain, so that it can't end early and go on as MoonVane's words. */
const quoted = (word: string) => `“${word.replace(/[“”]/g, '"')}”`;

/**
 * What Claude reads: the words under one line that says they aren't the user's. It quotes the user's word a coordinator
 * writes under, so that a session can tell what they asked for from what the coordinator makes of it.
 */
export const attributed = (text: string, by: SaidBy): string => {
  const under = by.word === undefined || by.rule ? "" : `, who typed this to it: ${quoted(by.word)}`;
  return `Message from ${writerOf(by)}, not from the person you work for${under}${under ? "" : ":"}\n\n${text}`;
};

/**
 * The words without that line, which Claude Code puts on one line with them where it names a session. It cuts that short,
 * which can be inside the quote: then none of them are left.
 */
export const unattributed = (text: string): string =>
  text.replace(
    /^Message from (the coordinator|MoonVane), not from the person you work for(:|, who typed this to it: “[^“”]*(?:”|$))\s*/,
    "",
  );

/** Throws when it can't be written. Readable by this user only: a coordinator's message holds what they typed. */
export function keepSaid(message: string, by: SaidBy): void {
  mkdirSync(dirname(saidFile()), { recursive: true });
  appendFileSync(saidFile(), `${JSON.stringify({ message, by })}\n`, { mode: 0o600 });
  // One from before keeps the mode it had.
  chmodSync(saidFile(), 0o600);
}

/** Who said each message that isn't the user's, by its id. */
export function readSaid(): Map<string, SaidBy> {
  const lines = readJsonl<{ message?: unknown; by?: unknown }>(saidFile());
  return new Map(
    lines.flatMap(({ message, by }): [string, SaidBy][] => {
      const said = saidByOf(by);
      return typeof message === "string" && said ? [[message, said]] : [];
    }),
  );
}

/** Keeps who said the messages of a copied session, whose ids are new: `idOf` has each one's by its old id. */
export function keepSaidOfCopy(idOf: ReadonlyMap<string, string>): void {
  const said = readSaid();
  for (const [from, to] of idOf) {
    const by = said.get(from);
    if (by) keepSaid(to, by);
  }
}
