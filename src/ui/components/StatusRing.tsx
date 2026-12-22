import { Spark } from "./Spark.js";

export type RingState = "idle" | "waiting" | "working" | "done" | "error";

interface StatusRingProps {
  state: RingState;
  /** 12: pills. 14: session rows and question headers. 16: menu bar. */
  size: 12 | 14 | 16;
}

/**
 * The one "needs me" mark. Each state is its own shape, so it reads without colour; the word beside it is
 * the accessible text, so the ring itself is decorative.
 */
export function StatusRing({ state, size }: StatusRingProps) {
  if (state === "working") return <Spark size={size} spinner="working" />;
  return (
    <svg className="kd-ring" data-state={state} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {state === "waiting" ? <circle cx="8" cy="8" r="7" /> : <circle cx="8" cy="8" r="6.25" />}
      {state === "done" && <path d="M5 8.2 7.1 10.2 11 6" />}
      {state === "error" && <path d="m5.7 5.7 4.6 4.6m0-4.6-4.6 4.6" />}
    </svg>
  );
}
