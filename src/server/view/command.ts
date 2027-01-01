// The command line of the view: the words of the shell, without `moonvane --remote-control` before them.

import { REMOTE_WORDS } from "../remote-words.js";

/** `serve` is systemd's alone, `view` is already open, and the view itself is what `status` says. */
const WORDS = [
  ...REMOTE_WORDS.filter(([typed]) => typed !== "serve" && typed !== "view <word>" && typed !== "status"),
  ...REMOTE_WORDS.filter(([typed]) => typed === "status"),
];

/** The words that start as `text` does, or the one that is being filled in. */
export function suggestions(text: string): typeof REMOTE_WORDS {
  const [first = "", ...rest] = text.trimStart().split(" ");
  return WORDS.filter(([typed]) => (rest.length > 0 ? typed.split(" ")[0] === first : typed.startsWith(first)));
}

/** What of `typed` can be written already: all that stands before the first thing that is yours to fill in. */
export const startOf = (typed: string): string => typed.split(/[<[]/)[0] ?? "";

/** Whether `text` can run as it stands. When it can't, the suggestion it is at completes it. */
export function ready(text: string, suggestion: string | undefined): boolean {
  if (suggestion === undefined) return true;
  const [first, ...rest] = wordsIn(text);
  return first === suggestion.split(" ")[0] && (rest.length > 0 || !suggestion.includes("<"));
}

/** `text` in words, as a shell has them: one in quotes can have spaces. */
export const wordsIn = (text: string): string[] =>
  [...text.matchAll(/"([^"]*)"|(\S+)/g)].map(([, quoted, bare]) => quoted ?? bare ?? "");
