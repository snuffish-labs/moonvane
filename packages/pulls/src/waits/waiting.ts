// Who waits in a discussion, and a comment's words on one line. Sync processes run it, so it has no Node or Electron.

import type { ItemComment, ReadDiscussion } from "../protocol.js";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", apos: "'" };

/** A character by its number; one that doesn't exist is left as it was written. */
const charOf = (code: number, written: string) => (code <= 0x10ffff ? String.fromCodePoint(code) : written);

/** A comment on one line, for a list: only its words. */
export function plainText({ format, text }: ItemComment["text"]): string {
  const words =
    format === "html"
      ? text
          .replace(/<(style|script)\b.*?<\/\1>/gis, "")
          .replace(/<\/?(?:p|div|br|li|ul|ol|tr|td|th|h[1-6]|table|pre|blockquote)\b[^>]*>/gi, " ")
          .replace(/<[^>]*>/g, "")
          .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (written, decimal, hex, name) => {
            if (name) return ENTITIES[name] ?? written;
            return charOf(decimal ? Number(decimal) : Number.parseInt(hex, 16), written);
          })
      : text
          .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
          .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/\*\*|__|`+|^\s*(?:#+|>|[-*])\s/gm, "");
  return words.replace(/\s+/g, " ").trim();
}

/** Whether a comment wants an answer: it asks, or names someone. */
const asks = ({ text, mentions }: ItemComment) =>
  mentions === true ||
  plainText(text)
    // A question mark inside an address asks nothing; one after it does.
    .replace(/https?:\/\/\S+?(?=[?!.,)]*(?:\s|$))/g, "")
    .includes("?");

/** Who waits, and the comment that says so: the last one that mentions you since you wrote, else the last one. */
export function waiting(comments: readonly ItemComment[]): Pick<ReadDiscussion, "waits" | "with" | "comment"> | null {
  const last = comments.at(-1);
  if (!last) return null;
  const since = comments.slice(comments.findLastIndex((c) => c.author.you) + 1);
  const mention = since.findLast((c) => c.mentionsYou);
  const { id, author, text, created } = mention ?? last;
  const others = last.author.you && asks(last);
  return {
    waits: mention ? "you" : others ? "others" : "nobody",
    with: author.you ? (comments.findLast((c) => !c.author.you)?.author ?? author) : author,
    comment: { id, author, text: plainText(text), created },
  };
}
