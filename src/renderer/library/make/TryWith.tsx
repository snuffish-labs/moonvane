import type { JsonObject } from "@moonvane/dsl";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import type { DraftDrawn } from "../../../shared/templates.js";

/** A switch of a few choices in a row, moved through with the arrows. */
export function Segments<T extends string>(props: {
  label: string;
  value: T;
  choices: readonly (readonly [T, string])[];
  onPick: (to: T) => void;
}) {
  const { label, value, choices, onPick } = props;
  return (
    <RadioGroup
      className="kd-segmented"
      aria-label={label}
      value={value}
      onValueChange={(v) => onPick(choices.find(([one]) => one === v)?.[0] ?? value)}
    >
      {choices.map(([one, name]) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={one} className="kd-segment">
          <Radio value={one} className="kd-sr-only" />
          {name}
        </label>
      ))}
    </RadioGroup>
  );
}

/** The data a draft is tried with: what it shows, or another set by its name. It changes the picture and not the draft. */
export const triedWith = (drawn: DraftDrawn, set: string | null) =>
  // JSON, as the draft's file had it.
  drawn.others.find((one) => one.name === set)?.data as JsonObject | undefined;

/** Tries the draft with the sets Claude named; nothing while there is only what it shows. */
export function TryWith(props: { drawn: DraftDrawn; set: string | null; onSet: (to: string | null) => void }) {
  const { drawn, set, onSet } = props;
  const { shown, others } = drawn;
  if (others.length === 0) return null;
  const first = shown ?? "As it is drawn";
  return (
    <div className="kd-make-try">
      <span className="kd-library-panel-head">Try it with</span>
      <Segments
        label="Try it with"
        value={others.some((one) => one.name === set) && set !== null ? set : first}
        choices={[first, ...others.map((one) => one.name)].map((name) => [name, name] as const)}
        onPick={(to) => onSet(to === first ? null : to)}
      />
    </div>
  );
}
