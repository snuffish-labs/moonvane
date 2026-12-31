import { HAND_IN_FINDINGS_TOOL } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { OwnReview } from "../../shared/findings.js";
import { groupTurns, toolInput, toolResults } from "../chat/turn.js";
import { changedPaths, EDITS } from "../chat/turn-steps.js";

/**
 * How many files Claude changed in the session, and when the last turn that changed any began and ended (`at`), or began
 * while it runs. `readBy`: the reviews Claude did itself in that turn, after its last change.
 */
export type Work = { files: number; began: number; at: number; readBy: readonly unknown[] };

/** Whether a review read all that Claude changed. */
export const hasRead = ({ by, from }: OwnReview, { began, at, readBy }: Work): boolean =>
  from > (readBy.includes(by) ? began : at);

/** Whose reviews of the session's own changes Claude handed in after the last file it changed in these messages. */
function readAfter(messages: readonly UIMessage[]): unknown[] {
  const results = toolResults(messages);
  const calls = messages
    .flatMap((m) => m.parts)
    .filter((p) => p.type === "tool-call")
    .filter((c) => results.get(c.id) === "done");
  return calls
    .slice(calls.findLastIndex((c) => EDITS.has(c.name)) + 1)
    .filter((c) => c.name === HAND_IN_FINDINGS_TOOL && toolInput(c).pull === undefined)
    .map((c) => toolInput(c).by);
}

export function workOf(messages: readonly UIMessage[]): Work {
  const last = groupTurns(messages).findLast((t) => changedPaths(t.rest).size > 0);
  const { startedAt: began = 0, endedAt: at = began } = last?.info ?? {};
  return { files: changedPaths(messages).size, began, at, readBy: readAfter(last?.rest ?? []) };
}
