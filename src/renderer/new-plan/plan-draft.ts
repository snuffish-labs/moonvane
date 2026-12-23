// What the New plan sheet's editor does to a plan (board Written by hand), each with the line the caret goes to next.

import type { PlanDraft } from "@moonvane/core/plan";

/** A line of the editor: a phase's name when `step` is null, the plan's own name when `phase` is too. */
export type Line = { phase: number | null; step: number | null };
/** A changed plan, and the line the caret goes to. */
export type Edit = { draft: PlanDraft; at: Line };

type Phase = PlanDraft["phases"][number];

export const blankPlan = (): PlanDraft => ({ name: "", goal: null, phases: [{ name: "", steps: [] }] });

const withPhase = (draft: PlanDraft, at: number, change: (phase: Phase) => Phase): PlanDraft => ({
  ...draft,
  phases: draft.phases.map((phase, i) => (i === at ? change(phase) : phase)),
});

/** Puts `text` on a line; one past a phase's last step adds that step. A line break pasted in becomes a space. */
export function write(draft: PlanDraft, { phase, step }: Line, text: string): PlanDraft {
  const line = text.replace(/\s*[\r\n]+\s*/g, " ");
  if (phase === null) return { ...draft, name: line };
  return withPhase(draft, phase, (p) =>
    step === null
      ? { ...p, name: line }
      : { ...p, steps: [...p.steps.slice(0, step), line, ...p.steps.slice(step + 1)] },
  );
}

/**
 * ↵: a new step after this line. An empty one there already is used, as is the row after the last step, which is no step
 * until something is written in it. From the plan's name it goes to phase 1.
 */
export function enter(draft: PlanDraft, { phase, step }: Line): Edit {
  if (phase === null) return { draft, at: { phase: 0, step: null } };
  const steps = draft.phases[phase]?.steps ?? [];
  const next = step === null ? 0 : step + 1;
  if (step !== null && !steps[step]) return { draft, at: { phase, step } };
  if (!steps[next]) return { draft, at: { phase, step: next } };
  return {
    draft: withPhase(draft, phase, (p) => ({ ...p, steps: p.steps.toSpliced(next, 0, "") })),
    at: { phase, step: next },
  };
}

/** ⌫ in an empty step: takes it out, and goes to the line before it. */
export function removeStep(draft: PlanDraft, phase: number, step: number): Edit {
  return {
    draft: withPhase(draft, phase, (p) => ({ ...p, steps: p.steps.toSpliced(step, 1) })),
    at: { phase, step: step === 0 ? null : step - 1 },
  };
}

export function addPhase(draft: PlanDraft): Edit {
  return {
    draft: { ...draft, phases: [...draft.phases, { name: "", steps: [] }] },
    at: { phase: draft.phases.length, step: null },
  };
}

/** Moves a phase one place up (-1) or down (1), the caret with it; null when it is first or last already. */
export function movePhase(draft: PlanDraft, from: number, by: -1 | 1, step: number | null): Edit | null {
  const phase = draft.phases[from];
  const to = from + by;
  if (!phase || to < 0 || to >= draft.phases.length) return null;
  return {
    draft: { ...draft, phases: draft.phases.toSpliced(from, 1).toSpliced(to, 0, phase) },
    at: { phase: to, step },
  };
}

/** Takes a phase out; the next one, else the one before, gets the caret. */
export function removePhase(draft: PlanDraft, at: number): Edit {
  const phases = draft.phases.toSpliced(at, 1);
  return { draft: { ...draft, phases }, at: { phase: Math.min(at, phases.length - 1), step: null } };
}

/** Whether anything is written in it, so that closing the sheet would lose something. */
export const written = (draft: PlanDraft) =>
  [draft.name, draft.goal ?? "", ...draft.phases.flatMap((p) => [p.name, ...p.steps])].some(
    (text) => text.trim() !== "",
  );

/** What a plan still lacks before it can be saved, in words; null when nothing. */
export function missing(draft: PlanDraft): string | null {
  const nameless = draft.phases.findIndex((p) => !p.name.trim() && p.steps.some((s) => s.trim()));
  if (!draft.name.trim() || draft.phases.every((p) => !p.name.trim())) return "Name the plan and one phase to start.";
  return nameless === -1 ? null : `Name phase ${nameless + 1} to start, or remove it.`;
}

/** "4 phases · 10 steps"; no steps are counted before there are any. */
export function counted(draft: PlanDraft): string {
  const steps = draft.phases.flatMap((p) => p.steps).filter((s) => s.trim()).length;
  const of = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
  return [of(draft.phases.length, "phase"), ...(steps > 0 ? [of(steps, "step")] : [])].join(" · ");
}
