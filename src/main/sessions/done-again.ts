import type { HostMsg } from "@moonvane/core/protocol";
import type { SessionInfo } from "./sessions.js";

type Mark = Pick<SessionInfo, "done" | "doneAt" | "doneByClaude">;

/** Whether a session a coordinator started is done again once it finished one more thing (CT2, CT7). */
export type Again = {
  /** It was done before the work it has now. */
  wasDone: boolean;
  /** Its last turn was stopped or failed, or it reported something left. Also until a new process had work. */
  unfinished: boolean;
  /** Something it started runs beside its turns, and Claude goes on once that ends. */
  background: boolean;
  /** The messages it was sent since its done mark came off, while Claude has none of them, and that mark. */
  opening: { messages: readonly string[]; mark: Mark } | null;
};

export const notAgain = (wasDone = false): Again => ({ wasDone, unfinished: true, background: false, opening: null });

/** Whether a report leaves nothing: Claude may write that as a word, though it is asked for an empty string. */
const isNothing = (left: string) => /^(nothing|none|n\/a)?[.!]?$/i.test(left.trim());

/** `again` after what the session's host said. */
export function heardOf(again: Again, msg: HostMsg): Again {
  switch (msg.type) {
    case "work":
      return { ...again, unfinished: false };
    case "failed":
    case "interrupted":
      return { ...again, unfinished: true };
    case "report":
      return { ...again, unfinished: !isNothing(msg.left) };
    case "background":
      return { ...again, background: msg.tasks.length > 0 };
    case "said":
      return msg.id !== undefined && again.opening?.messages.includes(msg.id)
        ? { ...again, wasDone: true, opening: null }
        : again;
    default:
      return again;
  }
}

/** Whether its work is finished as far as its turns say. Its folder, its cards and its questions are for the caller. */
export const isFinished = ({ wasDone, unfinished, background }: Again): boolean =>
  wasDone && !unfinished && !background;
