// Finds the question Claude leaves you at the end of a turn: the one it gave with its report, else the one its reply ends
// on (decision 0064), by a plain rule on the last paragraph, no model.

import type { UIMessage } from "@tanstack/ai";
import { type Asks, REPORT_TOOL, reportOf } from "../protocol.js";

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

/** The question in the newest report in `messages` that went, and that `call`'s id; null when it asks nothing. */
export function reportedQuestion(messages: readonly UIMessage[]): { call: string; asks: Asks } | null {
  const parts = messages.flatMap((m) => m.parts);
  const went = new Set(parts.flatMap((p) => (p.type === "tool-result" && p.state !== "error" ? [p.toolCallId] : [])));
  const call = parts.findLast((p) => p.type === "tool-call" && p.name === REPORT_TOOL && went.has(p.id));
  if (call?.type !== "tool-call") return null;
  const asks = reportOf(inputOf(call))?.asks;
  return asks ? { call: call.id, asks } : null;
}

/** A call's input, which one that just ran has as its arguments' text alone. */
function inputOf({ input, arguments: text }: Extract<UIMessage["parts"][number], { type: "tool-call" }>): unknown {
  if (input !== undefined) return input;
  try {
    return JSON.parse(text);
  } catch {
    // Cut short while it was written, so nothing was reported.
    return null;
  }
}
