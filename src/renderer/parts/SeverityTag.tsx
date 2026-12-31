import type { Severity } from "@moonvane/core/protocol";

export const SEVERITY_WORDS: Record<Severity, string> = {
  blocking: "Blocking",
  "should-fix": "Should fix",
  minor: "Minor",
};
const TONES: Record<Severity, string | undefined> = { blocking: "error", "should-fix": "warning", minor: undefined };

/** How serious a review skill's finding is. */
export const SeverityTag = ({ of }: { of: Severity }) => (
  <span className="kd-pulls-tag" data-tone={TONES[of]}>
    {SEVERITY_WORDS[of]}
  </span>
);
