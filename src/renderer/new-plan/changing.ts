// Asking Claude to change the plan in the New plan sheet (plan PN4), what it changed, and taking that back.

import type { PlanDraft } from "@moonvane/core/plan";
import type { PlanChange } from "@moonvane/core/plan-draft";
import type { ProviderId } from "@moonvane/core/protocol";
import { useRef, useState } from "react";
import { type PlanMark, planMarks } from "../../shared/plan-marks.js";
import { errorText } from "../error-text.js";
import { providerName } from "../parts/provider-badge.js";
import { useClaude } from "./claude.js";
import type { PlanEditing } from "./PlanEditor.js";

/** The marks by the phase itself, not its place: one you move keeps its mark, and one you edit is yours and loses it. */
export type Marks = ReadonlyMap<PlanDraft["phases"][number], PlanMark | null>;
type Change = { did: string; before: PlanDraft; after: PlanDraft; marks: Marks };

export type Changing = ReturnType<typeof useChanging>;

export function useChanging(props: {
  editing: PlanEditing;
  words: string;
  setWords: (words: string) => void;
  setError: (message: string | null) => void;
  ask: (draft: PlanDraft, asked: string) => Promise<PlanChange | null>;
  cancel: () => void;
  provider?: ProviderId | undefined;
}) {
  const { editing, words, setError, provider } = props;
  const { draft } = editing;
  const claude = useClaude(props.cancel);
  /** The line you ask in. */
  const box = useRef<HTMLTextAreaElement>(null);
  const [running, setRunning] = useState(false);
  /** The last change, until it is undone. */
  const [change, setChange] = useState<Change | null>(null);
  return {
    box,
    running,
    change,
    /** You wrote in the plan since, which undoing the change would take too. */
    edited: change !== null && draft !== change.after,
    start() {
      const asked = words.trim();
      if (running || !asked) return;
      setRunning(true);
      setError(null);
      editing.enterPhase(-1);
      // The button you pressed goes off, and the next key would be the window's.
      box.current?.focus();
      const ended = () => setRunning(false);
      claude.ask(
        props.ask(draft, asked),
        ({ plan, did }) => {
          ended();
          const marks = planMarks(draft.phases, plan.phases);
          setChange({
            did,
            before: draft,
            after: plan,
            marks: new Map(plan.phases.map((p, i) => [p, marks[i] ?? null])),
          });
          editing.change(plan);
          props.setWords("");
        },
        (err) => {
          ended();
          setError(`${providerName(provider)} couldn't change the plan: ${errorText(err).replace(/\.$/, "")}.`);
        },
        ended,
      );
    },
    stop() {
      claude.stop();
      setRunning(false);
      box.current?.focus();
    },
    undo() {
      if (!change) return;
      editing.change(change.before);
      editing.enterPhase(-1);
      setChange(null);
      box.current?.focus();
    },
  };
}
