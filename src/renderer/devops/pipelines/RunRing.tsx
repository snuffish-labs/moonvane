import type { RunState } from "@moonvane/pulls/protocol";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import "./run-ring.css";

/** What a run, a job or a step does, in words. */
export const STATE_WORDS: Record<RunState, string> = {
  queued: "waits to start",
  running: "running",
  passed: "passed",
  failed: "failed",
  cancelled: "cancelled",
  skipped: "skipped",
};

/** How much of the ring is filled, in percent, for what runs and has no part that has ended. */
const BEGUN = 12;

/** How a run, a job or a step stands. While it runs, the ring fills by the share of its parts that have ended. */
export function RunRing(props: { state: RunState; jobs?: { done: number; of: number } | null; size?: 12 | 14 }) {
  const { state, jobs, size = 14 } = props;
  if (state === "failed") return <StatusRing state="error" size={size} />;
  if (state === "passed") return <StatusRing state="done" size={size} />;
  if (state !== "running") return <StatusRing state="idle" size={size} />;
  const share = jobs && jobs.done > 0 ? (jobs.done / jobs.of) * 100 : BEGUN;
  return (
    <svg className="kd-ring kd-run-ring" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" />
      <circle cx="8" cy="8" r="6.25" pathLength={100} strokeDasharray={`${share} 100`} transform="rotate(-90 8 8)" />
    </svg>
  );
}
