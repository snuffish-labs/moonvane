// The Review tab's line comments (plan step 6c): drafts only the user sees until Approve or Request changes sends them
// to the session as one message.

/** A comment on one line of a file; `line` is the new side's number, or the old side's for a removed line. */
export type DraftComment = { path: string; line: number; removed: boolean; text: string };

export type Verdict = "approve" | "changes";

/** The one message a review sends: the verdict, then each comment under its file and line, in file order. */
export function reviewMessage(verdict: Verdict, scope: string, drafts: readonly DraftComment[]): string {
  const head =
    verdict === "approve"
      ? `I reviewed your changes (${scope}) and approve them.`
      : `I reviewed your changes (${scope}). Please make these changes:`;
  if (drafts.length === 0) return head;
  const notes = drafts.map((d) => `- \`${d.path}:${d.line}\`${d.removed ? " (removed line)" : ""}: ${d.text.trim()}`);
  return `${head}${verdict === "approve" ? "\n\nA few notes:" : ""}\n\n${notes.join("\n")}`;
}
