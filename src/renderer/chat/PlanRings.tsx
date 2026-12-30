import type { PlanView } from "../../main/plans/plans.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";

/** A longer plan has no rings: they would leave no room for the words beside them, which say the same. */
const MOST_RINGS = 12;

/** `Phase 2/5 · Payment service`: the phase its session runs. */
export function whereIn({ phases, current }: PlanView): string {
  const name = phases.find((p) => p.number === current)?.name;
  return `Phase ${current}${phases.length > 0 ? `/${phases.length}` : ""}${name ? ` · ${name}` : ""}`;
}

/** A ring per phase of `plan`, with its session's own outlined; that one is as the session is, where `now` says it. */
export function PlanRings({ plan: { phases, current }, now = "idle" }: { plan: PlanView; now?: RingState }) {
  if (phases.length > MOST_RINGS) return null;
  return (
    <span className="kd-plan-rings" aria-hidden="true">
      {phases.map((p) => (
        <span key={p.number} className="kd-plan-ring" data-current={p.number === current || undefined}>
          <StatusRing state={p.done ? "done" : p.number === current ? now : "idle"} size={14} />
        </span>
      ))}
    </span>
  );
}
