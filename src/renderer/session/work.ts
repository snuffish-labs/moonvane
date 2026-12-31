import type { UIMessage } from "@tanstack/ai";
import { groupTurns } from "../chat/turn.js";
import { changedPaths } from "../chat/turn-steps.js";

/** How many files Claude changed in the session, and when the last turn that changed any ended, or began while it runs. */
export type Work = { files: number; at: number };

export function workOf(messages: readonly UIMessage[]): Work {
  const last = groupTurns(messages).findLast((t) => changedPaths(t.rest).size > 0);
  return { files: changedPaths(messages).size, at: last?.info?.endedAt ?? last?.info?.startedAt ?? 0 };
}
