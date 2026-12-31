// What review skills found, as main keeps it and the window shows it: in pull requests (plan RV2), and in what a session
// changed itself (plan RV6).

import type { SuggestedComment } from "@moonvane/azure-devops/protocol";
import { type Finding, findingOf } from "@moonvane/core/protocol";

/** A problem Claude's first read found too: the finding's place in its report, and the first read's comment. */
export type FoundTwice = { finding: number; comment: SuggestedComment };

/**
 * The whole of what one review found: which skill did it, the commit its lines are in, and when it was handed in.
 * `twice`: what the first read of that commit found too, and `of`, which of its comments that was asked about; absent
 * until Claude has compared the two.
 */
export type ReviewReport = {
  by: string;
  commit: string;
  at: string;
  findings: Finding[];
  twice?: { of: string; same: FoundTwice[] };
};

/** The reports on each pull request, by its key as text (`keyOf` in the window, `viewedKey` in main), newest first. */
export type ReviewReports = Record<string, ReviewReport[]>;

/** A finding in a session's own changes. `ticked`: Claude is asked to fix it. `before`: its line as the review read it. */
export type OwnFinding = Finding & { ticked: boolean; before?: string[] };

/**
 * What one skill found in a session's changes, when it handed that in, and from when it read them, in ms since the epoch:
 * a change after `from` it may not have seen. The session keeps it, and its findings until you have sent or discarded
 * them: it is then `over`.
 */
export type OwnReview = { by: string; at: number; from: number; findings: OwnFinding[]; over?: true };

function ownFindingOf(v: unknown): OwnFinding | null {
  const finding = findingOf(v);
  if (!finding) return null;
  const { ticked, before } = v as Record<string, unknown>;
  if (typeof ticked !== "boolean") return null;
  if (before === undefined) return { ...finding, ticked };
  return Array.isArray(before) && before.every((l) => typeof l === "string") ? { ...finding, ticked, before } : null;
}

function ownReviewOf(v: unknown): OwnReview | null {
  if (typeof v !== "object" || v === null) return null;
  // One saved before `from` was kept has none.
  const { by, at, from = at, findings, over } = v as Record<string, unknown>;
  if (typeof by !== "string" || typeof at !== "number" || typeof from !== "number" || !Array.isArray(findings))
    return null;
  const whole = findings.map(ownFindingOf).filter((f) => f !== null);
  if (whole.length !== findings.length || (over !== undefined && over !== true)) return null;
  return { by, at, from, findings: whole, ...(over && { over }) };
}

/** The reviews of a session's changes that a file gives; null when one isn't whole. */
export function ownReviewsOf(v: unknown): OwnReview[] | null {
  if (!Array.isArray(v)) return null;
  const whole = v.map(ownReviewOf).filter((r) => r !== null);
  return whole.length === v.length ? whole : null;
}
