// How one finding of a review skill reads (plan RV2, boards RV-list and RV-report): how serious it is, what is wrong,
// and what happens, the proof and the fix.

import type { Finding, Severity } from "@moonvane/core/protocol";
import { CommentMarkdown } from "../chat/Markdown.js";
import { SEVERITY_WORDS } from "./findings.js";

const TONES: Record<Severity, string | undefined> = { blocking: "error", "should-fix": "warning", minor: undefined };

export const SeverityTag = ({ of }: { of: Severity }) => (
  <span className="kd-pulls-tag" data-tone={TONES[of]}>
    {SEVERITY_WORDS[of]}
  </span>
);

/** Whether the review showed that it happens. */
export const sureOf = (f: Finding) => (f.verified ? "Verified" : "Plausible");

/** The start of a finding's folded line. */
export const FindingTitle = ({ finding }: { finding: Finding }) => (
  <>
    <SeverityTag of={finding.severity} />
    <b className="kd-draft-start">{finding.title}</b>
  </>
);

/** The head of a finding's card. */
export const FindingName = ({ finding }: { finding: Finding }) => (
  <>
    <SeverityTag of={finding.severity} />
    <span className="kd-finding-name">{finding.title}</span>
    <span className="kd-draft-note kd-finding-sure">{sureOf(finding)} · only you see it</span>
  </>
);

export const Facts = ({ finding }: { finding: Finding }) => (
  <dl className="kd-finding-facts">
    <dt>What happens</dt>
    <dd>
      <CommentMarkdown source={finding.happens} />
    </dd>
    <dt>Proof</dt>
    <dd>
      <CommentMarkdown source={finding.proof} />
    </dd>
    <dt>Fix</dt>
    <dd>
      <CommentMarkdown source={finding.fix} />
    </dd>
  </dl>
);
