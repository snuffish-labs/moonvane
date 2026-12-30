// The turn MoonVane closed in the middle of. Claude Code stores it as one you stopped after a quit, and as one that is
// done after a crash, so the window says how it ended.

import {
  COMPACT_FLAG,
  type CutBy,
  REMOVED_FLAG,
  STEERED_FLAG,
  TURN_FLAG,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";

/** The message that started the newest turn. */
export const newestTurn = (messages: readonly UIMessage[]): UIMessage | undefined =>
  messages.findLast((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);

/** What Claude Code answers a call that waited for your yes, or asked for one, once MoonVane was gone. */
const NOBODY_ANSWERED = /^Tool permission request failed: .*stream closed/;

/**
 * Whether the newest turn got to its end all the same: Claude goes on for some seconds after a crash. A turn that needed
 * your yes then didn't, though it ends on Claude's words about that.
 */
export function gotToItsEnd(messages: readonly UIMessage[]): boolean {
  const from = newestTurn(messages);
  const end = (from?.metadata?.[TURN_FLAG] as TurnInfo | undefined)?.end;
  // A turn ends on Claude's words, and one that was cut off nearly always on a call.
  // It can be compacted once it is over, or the turn after it removed.
  const last = messages.findLast((m) => !m.metadata || !(COMPACT_FLAG in m.metadata || REMOVED_FLAG in m.metadata));
  const refused = messages
    .slice(from ? messages.indexOf(from) : 0)
    .some((m) =>
      m.parts.some((p) => p.type === "tool-result" && typeof p.content === "string" && NOBODY_ANSWERED.test(p.content)),
    );
  return end === "done" && !refused && last?.role === "assistant" && last.parts.at(-1)?.type === "text";
}

/** `messages` with the turn that message `id` started ended by how MoonVane closed. */
export function withCut(messages: readonly UIMessage[], id: string, by: CutBy): readonly UIMessage[] {
  return messages.map((m) => {
    const info = m.metadata?.[TURN_FLAG] as TurnInfo | undefined;
    if (m.id !== id || !info) return m;
    return { ...m, metadata: { ...m.metadata, [TURN_FLAG]: { ...info, end: "stopped", cut: by } satisfies TurnInfo } };
  });
}
