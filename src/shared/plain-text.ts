/**
 * A stored message as the preview shows it: plain text, with the Markdown marks a reply is written in taken out
 * (fences, headings, emphasis, inline code, link targets, quote marks), so `**bold**` reads as bold's words.
 */
export function plainText(markdown: string): string {
  return markdown
    .replace(/^[ \t]*(```|~~~).*$\n?/gm, "")
    .replace(/^[ \t]{0,3}(#{1,6}|>)[ \t]?/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(^|[^\w*])[*_](?=\S)([^*_\n]*?\S)[*_](?![\w*])/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .trim();
}

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

/** Where the segmenter ends a sentence and a reader doesn't: inside an address, and after an abbreviation. */
const GOES_ON = /\S$|\b(?:e\.g|i\.e|vs|cf)\.\s*$/i;

/** The first sentence of plain text. */
export function firstSentence(text: string): string {
  let first = "";
  for (const { segment } of sentences.segment(text)) {
    first += segment;
    if (!GOES_ON.test(first)) break;
  }
  return first.trim();
}

/** The named entities Azure DevOps comments use; the Markdown parser leaves every entity as literal text. */
const ENTITIES: Record<string, string> = { nbsp: "\u00a0", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The shortcodes Azure Pipelines and teammates write; any other stays as typed. */
const EMOJI: Record<string, string> = {
  heavy_check_mark: "✔️",
  white_check_mark: "✅",
  x: "❌",
  heavy_multiplication_x: "✖️",
  warning: "⚠️",
  information_source: "ℹ️",
  exclamation: "❗",
  question: "❓",
  bulb: "💡",
  rocket: "🚀",
  tada: "🎉",
  thumbsup: "👍",
  "+1": "👍",
  thumbsdown: "👎",
  "-1": "👎",
  red_circle: "🔴",
  green_circle: "🟢",
  yellow_circle: "🟡",
};

function codePoint(n: number, raw: string): string {
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : raw;
}

/** Text as a reader sees it: `&nbsp;`, `&#39;` and `:warning:` turned into the characters they stand for. */
export function commentText(text: string): string {
  return text
    .replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (raw, dec, hex, name) => {
      if (dec) return codePoint(Number.parseInt(dec, 10), raw);
      if (hex) return codePoint(Number.parseInt(hex, 16), raw);
      return ENTITIES[name] ?? raw;
    })
    .replace(/:([a-z0-9_+-]+):/g, (raw, name: string) => EMOJI[name] ?? raw);
}

/** A fold in a comment opens and closes on lines of their own; anywhere else the tags are text. */
export const DETAILS_OPEN = /^\s*<details>\s*(?:<summary>(.*?)<\/summary>)?\s*$/i;
export const DETAILS_CLOSE = /^\s*<\/details>\s*$/i;
const FENCE = /^\s*(?:```|~~~)/;

/** What a comment says outside its folds, or all of it where that is nothing. */
function unfolded(markdown: string): string {
  let depth = 0;
  let code = false;
  const outside = markdown.split("\n").filter((line) => {
    if (depth === 0 && FENCE.test(line)) code = !code;
    if (code) return true;
    if (DETAILS_OPEN.test(line)) depth++;
    else if (depth > 0 && DETAILS_CLOSE.test(line)) depth--;
    else return depth === 0;
    return false;
  });
  const said = outside.join("\n");
  return said.trim() ? said : markdown.replace(/<\/?(?:details|summary)>/gi, " ");
}

/** Code, where a backslash is a backslash, or a sign with one in front of it, which Markdown shows as the sign alone. */
const CODE_OR_ESCAPED = /(`+)(?!`)[\s\S]*?[^`]\1(?!`)|\\([!-/:-@[-`{-~])/g;
/** Where Unicode has no characters of its own, so a sign can wait there while the Markdown around it is taken out. */
const PRIVATE_USE = 0xe000;

/** What someone wrote in a comment, on one line: no Markdown signs, folds or table lines, for a row or a notification. */
export function commentWords(markdown: string): string {
  const words = unfolded(markdown)
    .replace(CODE_OR_ESCAPED, (raw, _ticks, sign?: string) =>
      sign ? String.fromCharCode(PRIVATE_USE + sign.charCodeAt(0)) : raw,
    )
    .replace(/<br\s*\/?>/gi, " ")
    // A table's rule under its head says nothing, and its cells are words apart.
    .replace(/^[ \t]*\|?(?:[ \t]*:?-+:?[ \t]*\|)+[ \t:-]*$/gm, "")
    .replace(/^[ \t]*\|.*$/gm, (row) => row.replaceAll("|", " "));
  return commentText(plainText(words))
    .replace(/[\ue021-\ue07e]/g, (kept) => String.fromCharCode(kept.charCodeAt(0) - PRIVATE_USE))
    .replace(/\s+/g, " ")
    .trim();
}
