// The Review tab's line comments (plan step 6c): drafts only the user sees until Approve or Request changes sends them
// to the session as one message.

/**
 * Where a comment goes: a file's line, on the new side unless the line was removed, or with `end` every line from
 * `line` to `end` on that side.
 */
export type Spot = { path: string; line: number; end?: number; removed: boolean };

/**
 * A comment on a line of a file, or on a range of them. `before` holds the lines it was written on when its text
 * suggests a change (RX17), so the change reads as before and after without the file.
 */
export type DraftComment = Spot & { text: string; before?: string[] };

/** The line a comment shows under, as Azure DevOps shows a thread: the last one it covers. */
export const lastLine = (at: { line: number; end?: number }): number => at.end ?? at.line;

/** A comment's line number, or its range's: `21–23`. */
export const linesOf = (at: { line: number; end?: number }): string =>
  at.end === undefined ? `${at.line}` : `${at.line}–${at.end}`;

/** Whether a stored draft's `end` is one: absent, or a line after its first. */
export const isEnd = (end: unknown, line: number): boolean =>
  end === undefined || (typeof end === "number" && end > line);

/** Whether a stored draft's `before` is one: absent, or the lines as text. */
export const isBefore = (before: unknown): boolean =>
  before === undefined || (Array.isArray(before) && before.every((l) => typeof l === "string"));

/**
 * A suggested change, as Azure DevOps writes one from its light bulb and offers the author to apply: the lines that
 * replace the commented ones, in a `suggestion` fence.
 */
export const suggestionBlock = (lines: readonly string[]): string =>
  `\`\`\`suggestion\n${lines.map((l) => `${l}\n`).join("")}\`\`\``;

const SUGGESTION = /^```suggestion[ \t]*\n([\s\S]*?)^```[ \t]*$/m;

/** A comment's text without its suggestion block, and the block's lines; null when it holds no block. */
export function suggestionOf(text: string): { prose: string; after: string[] } | null {
  // Azure DevOps keeps the line ends a browser sent, which may be \r\n.
  const plain = text.replace(/\r\n/g, "\n");
  const block = SUGGESTION.exec(plain);
  if (!block) return null;
  const body = block[1] ?? "";
  const prose = `${plain.slice(0, block.index)}${plain.slice(block.index + block[0].length)}`.trim();
  return { prose, after: body === "" ? [] : body.replace(/\n$/, "").split("\n") };
}

/** A suggested change for Claude, which can't apply Azure DevOps' block: the lines as they are and as they should be. */
function beforeAndAfter(before: readonly string[], after: readonly string[]): string {
  const fence = (lines: readonly string[]) => ["  ```", ...lines.map((l) => `  ${l}`), "  ```"].join("\n");
  return `\n\n  Before:\n${fence(before)}\n  After:\n${fence(after)}`;
}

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
    const suggested = d.before ? suggestionOf(d.text) : null;
    if (!suggested || !d.before) return `- \`${d.path}:${linesOf(d)}\`${removed}: ${d.text.trim()}`;
    const prose = suggested.prose ? `: ${suggested.prose}` : "";
    return `- \`${d.path}:${linesOf(d)}\`${removed}${prose}${beforeAndAfter(d.before, suggested.after)}`;
  });
  return `${head}${verdict === "approve" ? "\n\nA few notes:" : ""}\n\n${notes.join("\n")}`;
}
