// How the New plan sheet gets from a goal to a plan (plan PN3): Claude drafts it, or you go on to write it yourself.

import type { PlanDraft } from "@moonvane/core/plan";
import type { ProviderId } from "@moonvane/core/protocol";
import { type RefObject, useRef, useState } from "react";
import { errorText } from "../error-text.js";
import { providerName } from "../parts/provider-badge.js";
import { useClaude } from "./claude.js";
import type { PlanEditing } from "./PlanEditor.js";
import type { Line } from "./plan-draft.js";

/** The plan's name. A new line each time: the caret goes only to a line it wasn't just sent to. */
const nameLine = (): Line => ({ phase: null, step: null });

export type Drafting = ReturnType<typeof useDrafting>;

export function useDrafting(props: {
  editing: PlanEditing;
  /** What was written on home. */
  goal: string;
  /** Takes the focus while Claude works. */
  main: RefObject<HTMLElement | null>;
  ask: (goal: string) => Promise<PlanDraft | null>;
  cancel: () => void;
  provider?: ProviderId | undefined;
}) {
  const { editing, main, provider } = props;
  const { draft } = editing;
  const claude = useClaude(props.cancel);
  const [step, setStep] = useState<"goal" | "drafting" | "edit">("goal");
  const [goal, setGoal] = useState(props.goal);
  /** What is in the line under the plan. */
  const [words, setWords] = useState("");
  /** The plan is the assistant's, with your edits. */
  const [drafted, setDrafted] = useState(false);
  /** Why the last draft failed. */
  const [failure, setFailure] = useState<string | null>(null);
  /** Where a stopped draft goes back to. */
  const cameFrom = useRef<"goal" | "edit">("goal");

  const said = (step === "edit" ? words : goal).trim();
  // Home still has the goal it gave.
  const isNew = (text: string) => text !== "" && text !== props.goal;
  const back = () => {
    setStep(cameFrom.current);
    if (cameFrom.current === "edit") editing.refocus();
  };
  return {
    ...{ step, goal, setGoal, words, setWords, drafted, failure },
    /** You said something closing the sheet would lose; a plan that is `saved` has its goal in its file. */
    unkept: (saved: boolean) => (said !== draft.goal && isNew(said)) || (!saved && isNew(draft.goal ?? "")),
    /** Has the assistant draft the plan from what is on this step. */
    start() {
      const text = step === "edit" ? words : goal;
      const wanted = text.trim();
      if (step === "drafting" || !wanted) return;
      cameFrom.current = step;
      setFailure(null);
      setGoal(text);
      setStep("drafting");
      // What had the focus goes, and the next key would be the window's.
      main.current?.focus();
      claude.ask(
        props.ask(wanted),
        (plan) => {
          // Main's goal has the work item's text too; the plan keeps your own words.
          editing.edit({ draft: { ...plan, goal: wanted }, at: nameLine() });
          editing.enterPhase(0);
          setDrafted(true);
          setWords("");
          setStep("edit");
        },
        (err) => {
          setFailure(`${providerName(provider)} couldn't draft the plan: ${errorText(err).replace(/\.$/, "")}.`);
          setStep("goal");
        },
        back,
      );
    },
    stop() {
      claude.stop();
      back();
    },
    writeMyself() {
      claude.stop();
      setFailure(null);
      setWords(goal);
      setStep("edit");
      editing.edit({ draft: { ...draft, goal: goal.trim() || null }, at: nameLine() });
    },
  };
}
