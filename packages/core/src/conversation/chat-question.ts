// Finds the question Claude leaves at the end of a reply (decision 0064): a plain rule on its last paragraph, no model.

/** A code block, which may be left open at the end. */
const FENCED = /^[ \t]*(`{3,}|~{3,}).*\n(?:[\s\S]*?^[ \t]*\1[`~]*[ \t]*$|[\s\S]*)/gm;
/** Between two paragraphs: a blank line, or the start of a list item, a heading or a quote. */
const BREAK = /\n\s*\n\s*|\n\s*(?=(?:[-*+]|\d+[.)]|#{1,6})\s|>)/;
const LEAD = /^(?:[-*+]|\d+[.)]|#{1,6})\s+/;
const SENTENCES = new Intl.Segmenter("en", { granularity: "sentence" });

/** The question a reply ends on, without its Markdown; null when its last paragraph doesn't end in a question mark. */
export function closingQuestion(reply: string): string | null {
  // A code block stands as a paragraph of its own that asks nothing.
  const paragraphs = reply.replace(FENCED, "\n\n`code`\n\n").trim().split(BREAK);
  const paragraph = (paragraphs.at(-1) ?? "").replace(LEAD, "").replace(/\s*\n\s*/g, " ");
  if (paragraph.startsWith(">") || !/\?[*_]*$/.test(paragraph)) return null;
  const plain = paragraph
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    // Code keeps its characters. A lone * or _ is emphasis only at a word's edge: snake_case keeps its own.
    .replace(
      /(`+)(.+?)\1|\*\*|__|(?<![\w*])[*_](?=\S)|(?<=\S)[*_](?![\w*])/g,
      (_, _ticks, code?: string) => code ?? "",
    );
  return [...SENTENCES.segment(plain)].at(-1)?.segment.trim() ?? null;
}
