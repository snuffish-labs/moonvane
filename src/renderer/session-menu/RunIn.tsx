// Run in (PN6, PN5): whether a plan's phase runs in the session you came from, which keeps what it knows, or a new one.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, useId } from "react";
import "./run-phase.css";

export type RunPlace = "this" | "new";

/** What a phase could run in beside a new session. */
export type FromSession = {
  /** How full the session's context is; null when it isn't known. */
  context: { percent: number } | null;
  /** Why the phase can't run in it; null when it can. */
  whyNot: string | null;
};

export function RunIn(props: {
  session: FromSession;
  /** The name of the session's folder. */
  folder: string;
  where: RunPlace;
  disabled: boolean;
  set: (where: RunPlace) => void;
}) {
  const { whyNot, context } = props.session;
  const id = useId();
  return (
    <section className="kd-run-phase-group" aria-labelledby={id}>
      <h3 id={id} className="kd-handoff-caps">
        Run in
      </h3>
      <RadioGroup
        className="kd-run-phase-list"
        aria-labelledby={id}
        value={props.where}
        disabled={props.disabled}
        onValueChange={(v) => props.set(v === "new" ? "new" : "this")}
      >
        <Place value="this" name="This session" disabled={whyNot !== null}>
          {whyNot ??
            `Claude keeps what it knows from here, and its model and mode.${context ? ` Context is ${Math.round(context.percent)}% full.` : ""}`}
        </Place>
        <Place value="new" name="A new session">
          Starts with only the plan, in {props.folder}.
        </Place>
      </RadioGroup>
    </section>
  );
}

/** One of Run in's places: its name, and what running there means. */
function Place(props: { value: RunPlace; name: string; disabled?: boolean; children: ReactNode }) {
  const { value, name, disabled = false, children } = props;
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
    <label className="kd-run-phase-place" data-disabled={disabled || undefined}>
      <Radio value={value} disabled={disabled} className="kd-sr-only" />
      <span className="kd-run-phase-dot" aria-hidden="true" />
      <span>
        <b>{name}</b>
        <span className="kd-sheet-note">{children}</span>
      </span>
    </label>
  );
}
