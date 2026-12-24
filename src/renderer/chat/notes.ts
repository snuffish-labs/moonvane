// Notes on parts of the conversation, attached to a message (plan QT). Claude gets them as Markdown under the message's
// own words: what is quoted in `> ` lines, then what you wrote about it. Pure.

import { openAfterEach } from "./fences.js";

export interface Note {
  /** What you selected in the conversation. */
  quote: string;
  /** What you wrote about it. */
  text: string;
}

/** A quoted line. `>50 files` is none: a quote has a space after its mark. */
const QUOTED = /^ {0,3}>(?: (.*))?$/;

/** A sent message's own words, and the notes under them. A quote you typed yourself reads as a note too. */
export function splitNotes(message: string): { words: string; notes: Note[] } {
  const lines = message.split("\n");
  const inFence = openAfterEach(lines);
  const words: string[] = [];
  const found: { quote: string[]; text: string[] }[] = [];
  let quoting = false;
  lines.forEach((line, i) => {
    const quoted = inFence[i] ? null : QUOTED.exec(line);
    if (quoted && !quoting) found.push({ quote: [], text: [] });
    quoting = quoted !== null;
    const note = found.at(-1);
    if (quoted) note?.quote.push(quoted[1] ?? "");
    else (note?.text ?? words).push(line);
  });
  if (found.length === 0) return { words: message, notes: [] };
  const whole = (part: string[]) => part.join("\n").trim();
  return { words: whole(words), notes: found.map((n) => ({ quote: whole(n.quote), text: whole(n.text) })) };
}
