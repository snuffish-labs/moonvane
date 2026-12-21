// The Review tab's line comments (plan step 6c): drafts only the user sees until Approve or Request changes sends them
// to the session as one message.

/**
 * Where a comment goes: a file's line, on the new side unless the line was removed, or with `end` every line from
 * `line` to `end` on that side.
 */
export type Spot = { path: string; line: number; end?: number; removed: boolean };

/** A comment on a line of a file, or on a range of them. */
export type DraftComment = Spot & { text: string };

/** The line a comment shows under, as Azure DevOps shows a thread: the last one it covers. */
export const lastLine = (at: { line: number; end?: number }): number => at.end ?? at.line;

/** A comment's line number, or its range's: `21–23`. */
export const linesOf = (at: { line: number; end?: number }): string =>
  at.end === undefined ? `${at.line}` : `${at.line}–${at.end}`;

/** Whether a stored draft's `end` is one: absent, or a line after its first. */
export const isEnd = (end: unknown, line: number): boolean =>
  end === undefined || (typeof end === "number" && end > line);

export type Verdict = "approve" | "changes";

/** The one message a review sends: the verdict, then each comment under its file and line, in file order. */
export function reviewMessage(verdict: Verdict, scope: string, drafts: readonly DraftComment[]): string {
  const head =
    verdict === "approve"
      ? `I reviewed your changes (${scope}) and approve them.`
      : `I reviewed your changes (${scope}). Please make these changes:`;
  if (drafts.length === 0) return head;
  const notes = drafts.map((d) => {
    const removed = d.removed ? ` (removed ${d.end === undefined ? "line" : "lines"})` : "";
    return `- \`${d.path}:${linesOf(d)}\`${removed}: ${d.text.trim()}`;
  });
  return `${head}${verdict === "approve" ? "\n\nA few notes:" : ""}\n\n${notes.join("\n")}`;
}
