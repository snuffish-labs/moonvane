// Notes on parts of the conversation, attached to a message (plan QT). Claude gets them as Markdown under the message's
// own words and a line that says what they are: what is quoted in `> ` lines, then what you wrote about it. Pure.

import { NOTES } from "../../shared/copied.js";
import { openAfterEach } from "./fences.js";

export interface Note {
  /** What you selected in the conversation. */
  quote: string;
  /** What you wrote about it. */
  text: string;
}

/** A quoted line, as `withNotes` writes it. */
const QUOTED = /^ {0,3}>(?: (.*))?$/;

/** A sent message's own words, and the notes attached to them. A quote you typed yourself is among your words. */
export function splitNotes(message: string): { words: string; notes: Note[] } {
  const all = message.split("\n");
  const inWords = openAfterEach(all);
  const at = all.findIndex((line, i) => line === NOTES && !inWords[i]);
  if (at < 0) return { words: message, notes: [] };
  const lines = all.slice(at + 1);
  const inFence = openAfterEach(lines);
  const found: { quote: string[]; text: string[] }[] = [];
  let quoting = false;
  lines.forEach((line, i) => {
    const quoted = inFence[i] ? null : QUOTED.exec(line);
    if (quoted && !quoting) found.push({ quote: [], text: [] });
    quoting = quoted !== null;
    if (quoted) found.at(-1)?.quote.push(quoted[1] ?? "");
    else found.at(-1)?.text.push(line);
  });
  const whole = (part: string[]) => part.join("\n").trim();
  return { words: whole(all.slice(0, at)), notes: found.map((n) => ({ quote: whole(n.quote), text: whole(n.text) })) };
}
