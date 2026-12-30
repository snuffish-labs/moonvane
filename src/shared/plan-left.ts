type InPlan = { phases: readonly { number: number; done: boolean }[]; current: number };

/** Whether a phase after the one a plan's session runs (`current`) is left to do. */
export const hasPhaseLeft = ({ phases, current }: InPlan): boolean => phases.some((p) => p.number > current && !p.done);
