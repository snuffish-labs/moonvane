// The steps of making a template (plan LB11, pick 3A): a strip that says where you are, and what is settled so far, a line
// for each step. Change says it in the message box, for Claude.

import type { JsonObject } from "@moonvane/dsl";
import { Check } from "lucide-react";
import type { TemplateRef } from "../../../shared/templates.js";
import { Button } from "../../../ui/components/Button.js";
import { folderName } from "../../window/sessions.js";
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

/** What a new template's draft has: what you asked for, what it started from, and the way to Name and save. */
type New = {
  asked: string;
  startedFrom?: string | null;
  onStartFrom?: () => void;
  onName: (() => void) | null;
};
/** What a change has: its template as it is called, what its file says it is for, and the way to the source. */
type Changes = { of: { name: string; when: string | null; at: TemplateRef }; onSource: () => void };

type Line = {
  name: string;
  says: string;
  /** Null while that can't be done now; left out where it is done elsewhere. */
  change?: (() => void) | null;
};

/** The lines that a new template and a change each have of their own: those over the two they share, and the last. */
function ownLines(given: New | Changes, onChange: (start: string) => void): { first: Line[]; last: Line } {
  if ("of" in given) {
    const { of, onSource } = given;
    const shelf = of.at.shelf === "own" ? "your own templates" : folderName(of.at.folder);
    return {
      // Claude draws the surface alone, so what the file says of its template is changed in the source.
      first: [
        {
          name: "What it is for",
          says: of.when ?? "Its file doesn't say. A line “# when:” at the top of the source does.",
          change: onSource,
        },
      ],
      last: { name: "Name and shelf", says: `${of.name}, in ${shelf}.` },
    };
  }
  const { asked, startedFrom, onStartFrom, onName } = given;
  return {
    first: [
      {
        name: "What it is for",
        says: asked.trim() || "Nothing is said yet.",
        change: () => onChange("Change what it is for: "),
      },
      {
        name: "Starts from",
        says: startedFrom ? `Started from “${startedFrom}”.` : "Nothing: a new surface.",
        change: onStartFrom ?? (() => onChange("Start from ")),
      },
    ],
    last: { name: "Name and shelf", says: "Not yet.", change: onName },
  };
}

/** What is settled of a draft, a line for each step. */
export function StepLines(
  props: {
    source: string;
    data: JsonObject;
    /** Puts the start of a message to Claude in its box. */
    onChange: (start: string) => void;
  } & (New | Changes),
) {
  const { source, data, onChange } = props;
  const shows = showsWords(source);
  const drawn = source.trim() !== "";
  const { first, last } = ownLines(props, onChange);
  const lines: Line[] = [
    ...first,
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
    last,
  ];
  return (
    <ul className="kd-make-lines">
      {lines.map(({ name, says, change }) => (
        <li key={name}>
          <span className="kd-make-line-name">{name}</span>
          <span className="kd-make-line-says">{says}</span>
          {change !== undefined && (
            <Button
              variant="quiet"
              aria-label={`Change ${name.toLowerCase()}`}
              disabled={!change}
              onClick={() => change?.()}
            >
              Change
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
