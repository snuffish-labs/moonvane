import { StatusRing } from "./StatusRing.js";

type PillState = "waiting" | "working" | "done" | "error";

const words: Record<PillState, string> = { waiting: "waiting", working: "working", done: "done", error: "stopped" };

/** A word and at most a count, or the stage's own words for what runs. Errors get ✗ instead of a ring. */
export function StatusPill({ state, count, label }: { state: PillState; count?: number; label?: string }) {
  return (
    <span className="kd-pill" data-state={state}>
      {state === "error" ? <span aria-hidden="true">✗</span> : <StatusRing state={state} size={12} />}
      {label ?? words[state]}
      {count !== undefined && ` ${count}`}
    </span>
  );
}
