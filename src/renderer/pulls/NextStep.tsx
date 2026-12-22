import { Button } from "../../ui/components/Button.js";

/** What to do next about one of yours: a button with its key, or the words that stand in its place. Null for none. */
export type NextStep = { label: string; kbd: "M" | "S"; note: string; run: () => void } | string | null;

/** The next step in a row of the list. */
export function StepInRow({ step }: { step: NonNullable<NextStep> }) {
  if (typeof step === "string") return step;
  return (
    <Button variant="secondary" kbd={step.kbd} onClick={step.run}>
      {step.label}
    </Button>
  );
}
