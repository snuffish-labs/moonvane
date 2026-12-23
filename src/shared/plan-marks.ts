// What the New plan sheet marks once Claude changed the plan: the phases that are new, and those that aren't as they were.

import type { PlanDraft } from "@moonvane/core/plan";

export type PlanMark = "New" | "Changed";

type Phase = PlanDraft["phases"][number];

const line = (text: string) => text.replace(/\s+/g, " ").trim();
/** As main sends it to Claude: a blank step or a stray space the user left is no change of Claude's. */
const tidy = ({ name, steps }: Phase): Phase => ({ name: line(name), steps: steps.map(line).filter(Boolean) });

const sameSteps = (a: Phase, b: Phase) =>
  a.steps.length === b.steps.length && a.steps.every((s, i) => s === b.steps[i]);

/**
 * The mark of each phase in `after`, in order; null for one that was in `before` as it is, wherever it stood then. Each
 * phase before goes on as at most one after: the one just like it, else of its name, else with its steps, else the
 * first that kept one of its steps. So a phase split in two is one Changed and one New.
 */
export function planMarks(before: PlanDraft["phases"], after: PlanDraft["phases"]): (PlanMark | null)[] {
  const left = before.map(tidy);
  const now = after.map(tidy);
  const marks: (PlanMark | null)[] = now.map(() => "New");
  const pair = (mark: PlanMark | null, goesOnAs: (was: Phase, is: Phase) => boolean) => {
    for (const [i, is] of now.entries()) {
      if (marks[i] !== "New") continue;
      const at = left.findIndex((was) => goesOnAs(was, is));
      if (at === -1) continue;
      left.splice(at, 1);
      marks[i] = mark;
    }
  };
  pair(null, (was, is) => was.name === is.name && sameSteps(was, is));
  pair("Changed", (was, is) => was.name === is.name);
  pair("Changed", sameSteps);
  pair("Changed", (was, is) => was.steps.some((step) => is.steps.includes(step)));
  return marks;
}
