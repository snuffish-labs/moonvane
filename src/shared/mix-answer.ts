// Shared helper for mixing two or more options on a single-choice question card (plan MX).

/** Whether a single-select question has enough options to offer mixing. */
export const canMixQuestion = (multiSelect: boolean | undefined, optionCount: number): boolean =>
  !multiSelect && optionCount >= 2;

/** Format a mix request on a single-choice question so Claude proposes new combined choices. */
export function formatMixAnswer(labels: readonly string[], note = ""): string {
  const picked = labels.join(" + ");
  const extra = note.trim();
  const base = `Mix these options and propose new choices that combine them: ${picked}`;
  return extra ? `${base}. Notes: ${extra}` : base;
}
