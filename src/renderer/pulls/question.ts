// A question about lines selected in Files (RS3): how the message to Claude names them, and back from a message to the
// lines and the question, so the chat shows them as one place and the words asked. Pure, so tests can import it.

import { linesOf, type Spot } from "../review/comments.js";

/** Kept to one line above the question, in words Claude reads as they stand. */
export function questionText(question: string, about: Spot | null): string {
  if (!about) return question;
  const which = about.removed ? "removed line" : "line";
  return `About \`${about.path}\`, ${which}${about.end === undefined ? "" : "s"} ${linesOf(about)}:\n\n${question}`;
}

const ABOUT = /^About `([^`\n]+)`, (removed )?lines? (\d+)(?:–(\d+))?:\n\n/;

/** The lines a message asks about, null for none, and the question itself. */
export function questionOf(text: string): { about: Spot | null; question: string } {
  const match = ABOUT.exec(text);
  if (!match) return { about: null, question: text };
  const [said, path = "", removed, line, end] = match;
  const about = { path, line: Number(line), removed: removed !== undefined, ...(end ? { end: Number(end) } : {}) };
  return { about, question: text.slice(said.length) };
}
