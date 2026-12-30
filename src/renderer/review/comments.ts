// The Review tab's line comments (plan step 6c): drafts only the user sees until Approve or Request changes sends them
// to the session as one message.

import type { DraftComment, Part, SentComment, Spot } from "../../shared/sent-comments.js";

export type { DraftComment, Part, SentComment, Spot } from "../../shared/sent-comments.js";

/** `at` without its part: the lines whole. */
export const wholeLines = <T extends Spot>({ part: _, ...lines }: T): Omit<T, "part"> => lines;

/**
 * `d` where the lines it was written on stand in the file now, `lines`: the nearest place that has them all. It stays
 * where it is when they are gone, and names them to Claude all the same.
 */
export function movedTo<D extends DraftComment>(d: D, lines: readonly string[]): D {
  const { before } = d;
  if (d.removed || !before || before.length === 0) return d;
  const isAt = (at: number) => before.every((text, i) => lines[at - 1 + i] === text);
  const places = lines.flatMap((_, i) => (isAt(i + 1) ? [i + 1] : []));
  const [first, ...more] = places;
  if (first === undefined) return d;
  const line = more.reduce((best, at) => (Math.abs(at - d.line) < Math.abs(best - d.line) ? at : best), first);
  if (line === d.line) return d;
  return { ...d, line, ...(d.end !== undefined && { end: d.end + line - d.line }) };
}

/** How many comments are on each file, by its path; one on the whole pull request is on none. */
export function commentsByFile(comments: readonly { path: string | null }[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const { path } of comments) if (path) counts.set(path, (counts.get(path) ?? 0) + 1);
  return counts;
}

/** The line a comment shows under, as Azure DevOps shows a thread: the last one it covers. */
export const lastLine = (at: { line: number; end?: number }): number => at.end ?? at.line;

/** A comment's line number, or its range's: `21–23`. */
export const linesOf = (at: { line: number; end?: number }): string =>
  at.end === undefined ? `${at.line}` : `${at.line}–${at.end}`;

/** What tells a comment's place in its file from another's: its lines, side and selected code. */
export const placeKey = (at: { line: number; end?: number; removed: boolean; part?: Part }): string =>
  `${at.removed} ${linesOf(at)} ${at.part ? `${at.part.from}–${at.part.to}` : ""}`;

/** A fence for `text`, longer than any run of backticks in it, so none of them ends it. */
const fenceFor = (text: string) => "`".repeat(Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);

/**
 * A suggested change, as Azure DevOps writes one from its light bulb and offers the author to apply: the lines that
 * replace the commented ones, in a `suggestion` fence.
 */
export function suggestionBlock(lines: readonly string[]): string {
  const fence = fenceFor(lines.join("\n"));
  return `${fence}suggestion\n${lines.map((l) => `${l}\n`).join("")}${fence}`;
}

/** Its fence is longer than three where the lines hold one of their own. */
const SUGGESTION = /^(`{3,})suggestion[ \t]*\n([\s\S]*?)^\1`*[ \t]*$/m;

/** A comment's text without its suggestion block, and the block's lines; null when it holds no block. */
export function suggestionOf(text: string): { prose: string; after: string[] } | null {
  // Azure DevOps keeps the line ends a browser sent, which may be \r\n.
  const plain = text.replace(/\r\n/g, "\n");
  const block = SUGGESTION.exec(plain);
  if (!block) return null;
  const body = block[2] ?? "";
  const prose = `${plain.slice(0, block.index)}${plain.slice(block.index + block[0].length)}`.trim();
  return { prose, after: body === "" ? [] : body.replace(/\n$/, "").split("\n") };
}

/** A suggested change for Claude, which can't apply Azure DevOps' block: the lines as they are and as they should be. */
function beforeAndAfter(before: readonly string[], after: readonly string[], indent: string): string {
  const fence = fenceFor([...before, ...after].join("\n"));
  const fenced = (lines: readonly string[]) => [fence, ...lines, fence].map((l) => `${indent}${l}`).join("\n");
  return `\n\n${indent}Before:\n${fenced(before)}\n${indent}After:\n${fenced(after)}`;
}

/** The code a comment is about, for Claude: on the comment's own line, or fenced under it when that can't hold it. */
function aboutCode(text: string, said: string, indent: string): string {
  if (!/[`\n]/.test(text)) return `, on \`${text}\`: ${said}`;
  const fence = fenceFor(text);
  const code = [fence, ...text.split("\n"), fence].map((l) => `${indent}${l}`).join("\n");
  return `, on the code below: ${said}\n\n${code}`;
}

export type Verdict = "approve" | "changes";

/** How many lines of a long range are quoted at each end: enough to find it, and the message has a length limit. */
const ENDS = 5;

/** The code to quote with a comment: what was selected, or its lines whole; null for blank ones, which name no place. */
export function codeOf({ part, before = [] }: DraftComment): string | null {
  const lines = before.length > 2 * ENDS + 1 ? [...before.slice(0, ENDS), "…", ...before.slice(-ENDS)] : before;
  const text = part?.text ?? (lines.length === 1 ? lines[0]?.trim() : lines.join("\n")) ?? "";
  return text.trim() === "" ? null : text;
}

/** Claude may have edited a file since it was read here, and then the numbers point at other lines. */
const GO_BY_CODE = "The line numbers are from the diff I read. Where the code has moved since, go by the code.";

/** One comment for Claude, under its file and line; `marker` is what its place in the list starts with. */
function noteOf(d: DraftComment, marker: string): string {
  // What belongs to it stands under its first word.
  const indent = " ".repeat(marker.length + 1);
  const again = d.replyTo === undefined ? "" : ` (on your answer to comment ${d.replyTo})`;
  const at = `${marker} \`${d.path}:${linesOf(d)}\`${again}`;
  const suggested = d.before && !d.removed ? suggestionOf(d.text) : null;
  if (suggested && d.before)
    return `${at}${suggested.prose ? `: ${suggested.prose}` : ""}${beforeAndAfter(d.before, suggested.after, indent)}`;
  const removed = d.removed ? ` (removed ${d.end === undefined ? "line" : "lines"})` : "";
  const code = codeOf(d);
  const said = d.text.trim();
  return `${at}${removed}${code === null ? `: ${said}` : aboutCode(code, said, indent)}`;
}

const ANSWER_EACH =
  "When you are done, answer each comment by its number with MoonVane's answer_comments tool: whether you fixed it, and what you did or why not, or the answer to what it asks.";

/** `drafts` as they are sent, numbered on from the comments the session still has, so no two have the same number. */
export function numbered(drafts: readonly DraftComment[], kept: readonly SentComment[] = []): SentComment[] {
  const last = Math.max(0, ...kept.map((c) => c.n));
  return drafts.map((d, i) => ({ ...d, n: last + 1 + i }));
}

/**
 * The one message a review sends: the verdict, then each comment under its file and line, in file order. Changes are asked
 * for by number, for Claude to answer each (plan RV4).
 */
export function reviewMessage(verdict: Verdict, scope: string, drafts: readonly SentComment[]): string {
  const head =
    verdict === "approve"
      ? `I reviewed your changes (${scope}) and approve them.${drafts.length > 0 ? "\n\nA few notes:" : ""}`
      : `I reviewed your changes (${scope}). Please make these changes:`;
  if (drafts.length === 0) return head;
  const goByCode = drafts.some((d) => codeOf(d) !== null) ? [GO_BY_CODE] : [];
  const isAsked = verdict === "changes";
  const notes = drafts.map((d) => noteOf(d, isAsked ? `${d.n}.` : "-"));
  return [head, notes.join("\n"), ...goByCode, ...(isAsked ? [ANSWER_EACH] : [])].join("\n\n");
}
