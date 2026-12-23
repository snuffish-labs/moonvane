// The New plan sheet before there is a plan (plan PN3): what should be done at the end, then Claude drafting from it.

import { useId, useLayoutEffect, useRef } from "react";
import { Working } from "../handoff/Working.js";

export function GoalStep(props: {
  goal: string;
  setGoal: (goal: string) => void;
  drafting: boolean;
  /** Why the last draft failed. */
  failure: string | null;
  /** The footer asks something, and has the focus. */
  asking: boolean;
}) {
  const { goal, drafting, asking } = props;
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (drafting || asking || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [drafting, asking]);
  if (drafting)
    return (
      <>
        <p className="kd-newplan-goal">{goal}</p>
        <Working>Drafting the phases…</Working>
        <p className="kd-sheet-note">Claude only reads. This takes a minute or two.</p>
      </>
    );
  return (
    <>
      <label className="kd-handoff-caps" htmlFor={id}>
        What should be done at the end?
      </label>
      <textarea
        ref={box}
        id={id}
        className="kd-newplan-goalbox"
        placeholder="Describe the result, and anything that has to stay as it is"
        readOnly={asking}
        value={goal}
        onChange={(e) => props.setGoal(e.target.value)}
      />
      {props.failure && (
        <p className="kd-sheet-note kd-sheet-error" role="alert">
          {props.failure}
        </p>
      )}
    </>
  );
}
