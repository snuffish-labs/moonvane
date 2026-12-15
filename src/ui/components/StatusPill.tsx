import { StatusRing } from "./StatusRing.js";

type PillState = "waiting" | "working" | "done" | "error";

const words: Record<PillState, string> = { waiting: "waiting", working: "working", done: "done", error: "stopped" };

/** A word and at most a count. Errors get ✗ instead of a ring. */
export function StatusPill({ state, count }: { state: PillState; count?: number }) {
  return (
    <span className="kd-pill" data-state={state}>
      {state === "error" ? <span aria-hidden="true">✗</span> : <StatusRing state={state} size={12} />}
      {words[state]}
      {count !== undefined && ` ${count}`}
    </span>
  );
}
