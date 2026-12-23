// The plan as text to edit (board Written by hand): its name, then each phase with its steps. The phase you are in is
// lit, and has the row that adds a step and the buttons that move and remove it.

import type { PlanDraft } from "@moonvane/core/plan";
import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { altKey } from "../keys.js";
import type { Marks } from "./changing.js";
import { addPhase, type Edit, enter, type Line, movePhase, removePhase, removeStep, write } from "./plan-draft.js";

const nameOf = ({ phase, step }: Line) => `${phase ?? "plan"}:${step ?? "name"}`;

export type PlanEditing = {
  draft: PlanDraft;
  /** The phase the caret is in, or was in last; -1 for none, as once Claude changed the plan. */
  phase: number;
  root: RefObject<HTMLDivElement | null>;
  change: (draft: PlanDraft) => void;
  /** Makes a change that moves the caret. */
  edit: (edit: Edit | null) => void;
  enterPhase: (phase: number) => void;
  /** Puts the caret back in the phase it was in last. */
  refocus: () => void;
};

/** A plan being edited, from `start`. */
export function usePlanEditing(start: () => PlanDraft): PlanEditing {
  const [draft, change] = useState(start);
  const [phase, enterPhase] = useState(0);
  const [caret, setCaret] = useState<Line | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // The line may be new, so it takes the caret only once it is drawn.
  useLayoutEffect(() => {
    const line = caret && root.current?.querySelector<HTMLTextAreaElement>(`[data-line="${nameOf(caret)}"]`);
    if (!line) return;
    line.focus();
    line.setSelectionRange(line.value.length, line.value.length);
  }, [caret]);
  const edit = (next: Edit | null) => {
    if (!next) return;
    change(next.draft);
    if (next.at.phase !== null) enterPhase(next.at.phase);
    setCaret(next.at);
  };
  const refocus = () => setCaret({ phase: Math.max(phase, 0), step: null });
  return { draft, phase, root, change, edit, enterPhase, refocus };
}

/** One line of the plan, as tall as its text. */
function TextLine(props: {
  editing: PlanEditing;
  line: Line;
  text: string;
  label: string;
  placeholder: string;
  className: string;
  readOnly: boolean;
}) {
  const { editing, line, text } = props;
  const { draft, edit } = editing;
  const { phase, step } = line;
  const onKeyDown = (e: KeyboardEvent) => {
    // ↵ that picks a word in an input method isn't one for the plan.
    if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey || props.readOnly) return;
    if (e.altKey) {
      const by = { ArrowUp: -1, ArrowDown: 1 }[e.key] as -1 | 1 | undefined;
      if (by === undefined || phase === null) return;
      edit(movePhase(draft, phase, by, step));
    } else if (e.key === "Enter") edit(enter(draft, line));
    // Held down to clear a step, ⌫ stops there and doesn't go on to take steps out.
    else if (e.key === "Backspace" && !e.repeat && text === "" && phase !== null && step !== null)
      edit(removeStep(draft, phase, step));
    else return;
    e.preventDefault();
  };
  return (
    <textarea
      className={`kd-newplan-line ${props.className}`}
      data-line={nameOf(line)}
      aria-label={props.label}
      placeholder={props.placeholder}
      rows={1}
      readOnly={props.readOnly}
      value={text}
      onChange={(e) => editing.change(write(draft, line, e.target.value))}
      onKeyDown={onKeyDown}
    />
  );
}

function PhaseTools({ editing, mac, readOnly }: { editing: PlanEditing; mac: boolean; readOnly: boolean }) {
  const { draft, phase, edit } = editing;
  const move = (by: -1 | 1) => edit(movePhase(draft, phase, by, null));
  return (
    <span className="kd-newplan-tools">
      <Button variant="quiet" kbd={altKey(mac, "↑")} disabled={readOnly || phase === 0} onClick={() => move(-1)}>
        Up
      </Button>
      <Button
        variant="quiet"
        kbd={altKey(mac, "↓")}
        disabled={readOnly || phase === draft.phases.length - 1}
        onClick={() => move(1)}
      >
        Down
      </Button>
      <Button variant="quiet" disabled={readOnly} onClick={() => edit(removePhase(draft, phase))}>
        Remove
      </Button>
    </span>
  );
}

export function PlanEditor(props: {
  editing: PlanEditing;
  mac: boolean;
  readOnly: boolean;
  /** Claude is changing the plan. */
  busy: boolean;
  /** What Claude changed. */
  marks: Marks | undefined;
}) {
  const { editing, mac, readOnly, marks } = props;
  const { draft, edit } = editing;
  const line = { editing, readOnly };
  return (
    <div className="kd-newplan-edit" data-busy={props.busy || undefined} ref={editing.root}>
      <TextLine
        {...line}
        line={{ phase: null, step: null }}
        text={draft.name}
        label="Plan name"
        placeholder="Name the plan"
        className="kd-newplan-title"
      />
      <ol className="kd-newplan-phases">
        {draft.phases.map((phase, i) => {
          const here = i === editing.phase;
          // The row that adds a step comes after the last one, unless that is still empty.
          const rows = here && phase.steps.at(-1) !== "" ? [...phase.steps, ""] : phase.steps;
          return (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: a phase has nothing else to tell it by, and its fields hold no state.
              key={i}
              className="kd-newplan-phase"
              data-here={here || undefined}
              onFocus={() => editing.enterPhase(i)}
            >
              <div className="kd-newplan-phase-head">
                <span className="kd-newplan-number" aria-hidden="true">
                  {i + 1}
                </span>
                <TextLine
                  {...line}
                  line={{ phase: i, step: null }}
                  text={phase.name}
                  label={`Phase ${i + 1}`}
                  placeholder="Name the phase"
                  className="kd-newplan-name"
                />
                {marks?.get(phase) && <span className="kd-newplan-mark">{marks.get(phase)}</span>}
                {here && draft.phases.length > 1 && <PhaseTools editing={editing} mac={mac} readOnly={readOnly} />}
              </div>
              {rows.length > 0 && (
                <ul className="kd-newplan-steps">
                  {rows.map((step, j) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: as the phases above.
                    <li key={j}>
                      <span className="kd-newplan-box" aria-hidden="true" />
                      <TextLine
                        {...line}
                        line={{ phase: i, step: j }}
                        text={step}
                        label={`Phase ${i + 1}, step ${j + 1}`}
                        placeholder={rows.length === 1 ? "One step to tick off. ↵ adds another" : "Add a step"}
                        className="kd-newplan-step"
                      />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      <div>
        <Button variant="secondary" kbd={altKey(mac, "↵")} disabled={readOnly} onClick={() => edit(addPhase(draft))}>
          Add a phase
        </Button>
      </div>
    </div>
  );
}
