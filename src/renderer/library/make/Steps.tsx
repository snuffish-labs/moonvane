// The steps of making a template (plan LB11, pick 3A): a strip that says where you are, and what is settled so far, a line
// for each step. Change says it in the message box, for Claude.

import type { JsonObject } from "@moonvane/dsl";
import { Check } from "lucide-react";
import { Button } from "../../../ui/components/Button.js";
import { asksWords, showsWords } from "./words.js";

/** Steps with their numbers, a tick for each that is done. `at` is the one you are on, and with all done none is. */
export function StepStrip({ steps, at }: { steps: readonly string[]; at: number }) {
  return (
    <ol className="kd-make-steps">
      {steps.map((step, i) => (
        <li key={step} aria-current={i === at ? "step" : undefined} data-done={i < at || undefined}>
          <span className="kd-make-step-mark" aria-hidden="true">
            {i < at ? <Check /> : i + 1}
          </span>
          {step}
          {i < at && <span className="kd-sr-only">, done</span>}
        </li>
      ))}
    </ol>
  );
}

const VIEW_STEPS = ["What it is for", "Start from", "What it shows", "What it asks for", "Name and shelf"];

/** The view's strip: a new template is at its first step, a described one at its third, and a drawn one at the last. */
export const ViewSteps = ({ described, drawn }: { described: boolean; drawn: boolean }) => (
  <StepStrip steps={VIEW_STEPS} at={drawn ? 4 : described ? 2 : 0} />
);

/** What is settled of a draft, a line for each step. */
export function StepLines(props: {
  asked: string;
  source: string;
  data: JsonObject;
  /** Puts the start of a message to Claude in its box. */
  onChange: (start: string) => void;
  /** Opens Name and save: a name and a shelf are yours to give. Null while there is nothing to save. */
  onName: (() => void) | null;
}) {
  const { asked, source, data, onChange, onName } = props;
  const shows = showsWords(source);
  const drawn = source.trim() !== "";
  const lines: { name: string; says: string; change: (() => void) | null }[] = [
    {
      name: "What it is for",
      says: asked.trim() || "Nothing is said yet.",
      change: () => onChange("Change what it is for: "),
    },
    { name: "Starts from", says: "Nothing: a new surface.", change: () => onChange("Start from ") },
    {
      name: "What it shows",
      says: shows ?? (drawn ? "Its source has a mistake." : "Nothing is drawn yet."),
      change: () => onChange("Change what it shows: "),
    },
    {
      name: "What it asks for",
      says: asksWords(data) ?? (drawn ? "Nothing: it shows the same each time." : "Nothing is drawn yet."),
      change: () => onChange("Change what it asks for: "),
    },
    { name: "Name and shelf", says: "Not yet.", change: onName },
  ];
  return (
    <ul className="kd-make-lines">
      {lines.map(({ name, says, change }) => (
        <li key={name}>
          <span className="kd-make-line-name">{name}</span>
          <span className="kd-make-line-says">{says}</span>
          <Button
            variant="quiet"
            aria-label={`Change ${name.toLowerCase()}`}
            disabled={!change}
            onClick={() => change?.()}
          >
            Change
          </Button>
        </li>
      ))}
    </ul>
  );
}
