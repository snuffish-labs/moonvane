// What review skills found in the pull request on screen (plan RV2): each finding as a suggested comment with its facts.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { type Finding, SEVERITIES, type Severity } from "@moonvane/core/protocol";
import { createContext, useContext, useMemo } from "react";
import type { ReviewReport, ReviewReports } from "../../shared/findings.js";
import { type AskedComment, suggestionKey } from "./handled-suggestions.js";
import { keyOf } from "./next.js";

/** The reports on every pull request, as main pushes them. */
export const Reports = createContext<ReviewReports>({});

/** A finding is offered as a comment, which `text` holds; `finding` is what only you see of it. */
export type FoundComment = AskedComment & { finding: Finding };

const NONE: ReviewReport[] = [];

/** The reports on one pull request, and what they found: the most serious first, as each review ordered them. */
export function useReports(pull: InboxPull): { reports: readonly ReviewReport[]; found: readonly FoundComment[] } {
  const reports = useContext(Reports)[keyOf(pull)] ?? NONE;
  return useMemo(() => ({ reports, found: foundIn(reports) }), [reports]);
}

export function foundIn(reports: readonly ReviewReport[]): FoundComment[] {
  const all = reports.flatMap((r) =>
    r.findings.map((finding) => ({
      path: finding.path,
      line: finding.line,
      text: finding.text,
      head: r.commit,
      finding,
    })),
  );
  // Two reviews that write the same comment on the same line found one thing.
  const once = [...new Map([...all].reverse().map((c) => [suggestionKey(c), c])).values()].reverse();
  return SEVERITIES.flatMap((s) => once.filter((c) => c.finding.severity === s));
}

export const SEVERITY_WORDS: Record<Severity, string> = {
  blocking: "Blocking",
  "should-fix": "Should fix",
  minor: "Minor",
};
