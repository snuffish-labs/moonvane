// A comment on a line of a session's changes: as you draft it in Review, and once you have sent it, with Claude's answer
// (plan RV4), as the session keeps it.

import { type Answer, type AnswersCall, answerOf } from "@moonvane/core/protocol";

/** The code a comment is about, when that isn't its lines whole: from a character of its first line up to one of its last. */
export type Part = { from: number; to: number; text: string };

/**
 * Where a comment goes: a file's line, on the new side unless the line was removed, or with `end` every line from
 * `line` to `end` on that side. With `part`, only the selected code in them (RX20).
 */
export type Spot = { path: string; line: number; end?: number; removed: boolean; part?: Part };

/**
 * A comment on a line of a file, or on a range of them. `before` holds the lines it was written on, whole: Claude finds
 * them by it once they have moved (SS2), and a suggested change (RX17) reads as before and after without the file. `replyTo` is
 * the number of the comment whose answer it replies to.
 */
export type DraftComment = Spot & { text: string; before?: string[]; replyTo?: number };

/** A comment you asked for changes with. `n` is its number in the message, which no other one the session keeps has. */
export type SentComment = DraftComment & { n: number; answer?: Answer; settled?: true };

/** Whether a stored draft's `end` is one: absent, or a line after its first. */
const isEnd = (end: unknown, line: number): boolean => end === undefined || (typeof end === "number" && end > line);

/** Whether a stored draft's `part` is one: absent, or its characters and text. */
function isPart(part: unknown): boolean {
  if (part === undefined) return true;
  if (typeof part !== "object" || part === null) return false;
  const p = part as Record<string, unknown>;
  return typeof p.from === "number" && typeof p.to === "number" && typeof p.text === "string";
}

/** Whether a stored draft's `before` is one: absent, or the lines as text. */
const isBefore = (before: unknown): boolean =>
  before === undefined || (Array.isArray(before) && before.every((l) => typeof l === "string"));

/** Whether what the page's storage, the window or a file held is a draft comment. */
export function isDraftComment(v: unknown): v is DraftComment {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.path === "string" &&
    typeof d.line === "number" &&
    isEnd(d.end, d.line) &&
    typeof d.removed === "boolean" &&
    typeof d.text === "string" &&
    isPart(d.part) &&
    isBefore(d.before) &&
    (d.replyTo === undefined || typeof d.replyTo === "number")
  );
}

function isSentComment(v: unknown): v is SentComment {
  if (!isDraftComment(v)) return false;
  const { n, answer, settled } = v as Record<string, unknown>;
  return (
    Number.isSafeInteger(n) &&
    (answer === undefined || answerOf(answer) !== null) &&
    (settled === undefined || settled === true)
  );
}

/** The sent comments the window or a file gives; null when one isn't whole. */
export const sentCommentsOf = (v: unknown): SentComment[] | null =>
  Array.isArray(v) && v.every(isSentComment) ? v : null;

/**
 * The comments a session keeps once you sent a review of it: those you asked for changes with take the place of those
 * you have settled, and of those you reply to. None are `sent` once you approve, which settles them all; they stay, so
 * that the next review's have other numbers than an answer that is still on its way.
 */
export function afterReview(comments: readonly SentComment[], sent: readonly SentComment[]): SentComment[] {
  const isOver = (c: SentComment) => c.settled || sent.some((s) => s.replyTo === c.n);
  return sent.length > 0
    ? [...comments.filter((c) => !isOver(c)), ...sent]
    : comments.map((c) => ({ ...c, settled: true as const }));
}

/** The comments with Claude's answers to them, and what Claude is told; `error` when it answers one that isn't there. */
export function withAnswers(
  comments: readonly SentComment[],
  { answers }: AnswersCall,
): { comments: SentComment[]; text: string } | { error: string } {
  const given = new Map(answers.map(({ comment, ...answer }) => [comment, answer]));
  const unknown = [...given.keys()].filter((n) => !comments.some((c) => c.n === n));
  if (unknown.length > 0) {
    const there = comments.length > 0 ? `they are ${comments.map((c) => c.n).join(", ")}` : "there are none";
    return { error: `The review has no comment ${unknown.join(", ")}: ${there}. Nothing was kept.` };
  }
  const now = comments.map((c) => {
    const answer = given.get(c.n);
    return answer ? { ...c, answer } : c;
  });
  const left = now.filter((c) => !c.answer && !c.settled).map((c) => c.n);
  return {
    comments: now,
    text: `The user sees them in Review.${left.length > 0 ? ` Still without an answer: ${left.join(", ")}.` : ""}`,
  };
}

/** You are done with comment `n`, whatever Claude answered. */
export const settling = (comments: readonly SentComment[], n: number): SentComment[] =>
  comments.map((c) => (c.n === n ? { ...c, settled: true } : c));
