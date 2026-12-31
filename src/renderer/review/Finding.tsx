// How one finding of a review skill reads (plan RV2, boards RV-list, RV-report and RV-session-review): how serious it is,
// what is wrong, and what happens, the proof and the fix.

import type { Finding } from "@moonvane/core/protocol";
import type { ReactNode } from "react";
import { SeverityTag } from "../parts/SeverityTag.js";

/** Whether the review showed that it happens. */
export const sureOf = (f: Finding) => (f.verified ? "Verified" : "Plausible");

/** The start of a finding's folded line. */
export const FindingTitle = ({ finding }: { finding: Finding }) => (
  <>
    <SeverityTag of={finding.severity} />
    <b className="kd-draft-start">{finding.title}</b>
  </>
);

/** The head of a finding's card, with `note` after how sure the review is. */
export const FindingName = ({ finding, note = "only you see it" }: { finding: Finding; note?: string }) => (
  <>
    <SeverityTag of={finding.severity} />
    <span className="kd-finding-name">{finding.title}</span>
    <span className="kd-draft-note kd-listed-end">
      {sureOf(finding)} · {note}
    </span>
  </>
);

/** `look`: how its words are drawn. */
export const Facts = ({ finding, look }: { finding: Finding; look: (words: string) => ReactNode }) => (
  <dl className="kd-finding-facts">
    <dt>What happens</dt>
    <dd>{look(finding.happens)}</dd>
    <dt>Proof</dt>
    <dd>{look(finding.proof)}</dd>
    <dt>Fix</dt>
    <dd>{look(finding.fix)}</dd>
  </dl>
);
