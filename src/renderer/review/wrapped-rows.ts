import { indentOf } from "./indent.js";

/** Characters of Chinese, Japanese and Korean, and emoji: the code's font has none, so they come from one with em squares. */
const WIDE = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF01-\uFF60\p{Emoji_Presentation}`;
const HAS_WIDE = new RegExp(`[${WIDE}]`, "u");
/** How many characters wide those are: an em, where JetBrains Mono's own are 0.6 of one; a hair less than 1 / 0.6, so a sum of them never comes out over. */
const EM = 1.666;

/** What the browser keeps together as it wraps: a run of spaces, a wide character, or a word up to the hyphens after it. */
const PIECES = new RegExp(String.raw`\s+|[${WIDE}]|[^\s\-${WIDE}]+-*|-+`, "gu");

/** The pieces of `text`, which has no tabs, each with how wide it is and whether it is spaces. */
const piecesOf = (text: string) =>
  (text.match(PIECES) ?? []).map((p) => ({ size: HAS_WIDE.test(p) ? EM : p.length, spaces: !p.trim() }));

/** The width code wraps at, in characters: a line's first row has `first`, the wrapped ones are `hang` further in. */
export type Room = { first: number; hang: (text: string) => number };

/** `text` with its tabs as the spaces they take. */
function untabbed(text: string, tab: number): string {
  if (!text.includes("\t")) return text;
  let out = "";
  for (const c of text) out += c === "\t" ? " ".repeat(tab - (out.length % tab)) : c;
  return out;
}

/**
 * How many rows a line of code wraps to, counted without laying it out. It follows the browser's rules for
 * monospaced text close enough for a scrollbar: spaces hang at a row's end, a word goes to the next row whole, and one
 * wider than a row breaks anywhere.
 */
export function wrappedRows(line: string, tab: number, { first, hang }: Room): number {
  const text = untabbed(line, tab);
  if (text.length <= first && !HAS_WIDE.test(text)) return 1;
  const next = Math.max(1, Math.floor(first - hang(text)));
  let rows = 1;
  let row = first;
  let left = first;
  for (const piece of piecesOf(text)) {
    let { size } = piece;
    if (size > left && piece.spaces) size = left;
    if (size > left && left < row) {
      rows++;
      row = left = next;
    }
    while (size > left) {
      size -= left;
      rows++;
      row = left = next;
    }
    left -= size;
  }
  return rows;
}

/** How far the wrapped rows of a line sit in: 4 characters past its own indentation, at most `most`. */
export const hangIn = (most: number, tab: number) => (text: string) => Math.min(indentOf(text, tab) + 4, most);

/** How wide the longest of `lines` is, in characters. */
export const longestOf = (lines: readonly string[], tab: number): number =>
  lines.reduce((most, l) => {
    const text = untabbed(l, tab);
    return Math.max(most, HAS_WIDE.test(text) ? piecesOf(text).reduce((n, p) => n + p.size, 0) : text.length);
  }, 0);
