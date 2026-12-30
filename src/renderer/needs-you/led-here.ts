// What a session was asked and did before it came to wait for you, out of its conversation.

import type { UIMessage } from "@tanstack/ai";
import { gistOf } from "../chat/notes.js";
import { outcomeOf } from "../chat/outcome.js";
import { saidBy, signature } from "../chat/said.js";
import { groupTurns, type ToolCall, toolOutputs, toolResults, toolStatus } from "../chat/turn.js";
import { EDITS, type Row, receiptGroups, turnParts } from "../chat/turn-steps.js";
import { textOf } from "../chat/UserMessage.js";

export type LedHere = {
  /** The last the newest turn was asked, and by whom: "You", or who else wrote it. */
  asked: { by: string; words: string } | null;
  /** The last that Claude said in that turn; null while it has said nothing. */
  said: string | null;
};

export function ledHere(messages: readonly UIMessage[]): LedHere {
  const turn = groupTurns(messages).at(-1);
  if (!turn) return { asked: null, said: null };
  const { rest } = turn;
  // What you sent while Claude worked is among the rest.
  const user = rest.findLast((m) => m.role === "user") ?? turn.user;
  const by = user && saidBy(user);
  const words = user ? gistOf(textOf(user)) : "";
  const said = turnParts(rest).shown.findLast((s) => s.kind === "text");
  return { asked: words ? { by: by ? signature(by) : "You", words } : null, said: said?.text ?? null };
}

/** The files Claude changed in the whole session, each once with its lines, and how many more there are. */
export function changedSoFar(messages: readonly UIMessage[]): { rows: readonly Row[]; more: number } {
  const [outputs, results] = [toolOutputs(messages), toolResults(messages)];
  const edits = messages
    .flatMap((m) => m.parts)
    .filter((p): p is ToolCall => p.type === "tool-call" && EDITS.has(p.name) && results.get(p.id) === "done");
  const outcome = (call: ToolCall) => outcomeOf(call, toolStatus(call, results, false), outputs.get(call.id) ?? "");
  const [changed] = receiptGroups(edits, outcome);
  return changed ?? { rows: [], more: 0 };
}
