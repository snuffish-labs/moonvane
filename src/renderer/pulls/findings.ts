// What review skills found in the pull request on screen (plan RV2): each finding as a suggested comment with its facts.

import type { InboxPull, SuggestedComment } from "@moonvane/azure-devops/protocol";
import { type Finding, SEVERITIES } from "@moonvane/core/protocol";
import { createContext, useContext, useMemo } from "react";
import type { ReviewReport, ReviewReports } from "../../shared/findings.js";
import { hasSoFar } from "./by-claude.js";
import { type AskedComment, suggestionKey } from "./handled-suggestions.js";
import { keyOf } from "./next.js";

/** The reports on every pull request, as main pushes them. */
export const Reports = createContext<ReviewReports>({});

/**
 * A finding is offered as a comment, which `text` holds; `finding` is what only you see of it. `twin`: the first read's
 * comment on the same problem (plan RV10), which this one stands for.
 */
export type FoundComment = AskedComment & { finding: Finding; twin?: SuggestedComment };

const NONE: ReviewReport[] = [];

/** The reports on one pull request, and what they found: the most serious first, as each review ordered them. */
export function useReports(pull: InboxPull): { reports: readonly ReviewReport[]; found: readonly FoundComment[] } {
  const reports = useContext(Reports)[keyOf(pull)] ?? NONE;
  const { head, firstRead } = pull;
  return useMemo(() => ({ reports, found: foundIn(reports, { head, firstRead }) }), [reports, head, firstRead]);
}

export function foundIn(
  reports: readonly ReviewReport[],
  { head, firstRead }: Pick<InboxPull, "head" | "firstRead">,
): FoundComment[] {
  const read = hasSoFar(firstRead)?.comments ?? [];
  const all = reports.flatMap((r) =>
    r.findings.map((finding, i): FoundComment => {
      const said = r.commit === head ? r.twice?.same.find((p) => p.finding === i)?.comment : undefined;
      const twin = said && read.find((c) => suggestionKey(c) === suggestionKey(said));
      const { path, line, text } = finding;
      return { path, line, text, head: r.commit, finding, ...(twin && { twin }) };
    }),
  );
  // Two reviews that write the same comment on the same line found one thing.
  const once = [...new Map([...all].reverse().map((c) => [suggestionKey(c), c])).values()].reverse().map((c) => {
    const twin = all.find((a) => a.twin && suggestionKey(a) === suggestionKey(c))?.twin;
    return twin ? { ...c, twin } : c;
  });
  return SEVERITIES.flatMap((s) => once.filter((c) => c.finding.severity === s));
}
