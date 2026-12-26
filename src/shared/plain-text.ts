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

/** The first sentence of plain text. */
export const firstSentence = (text: string): string => [...sentences.segment(text)][0]?.segment.trim() ?? text;
