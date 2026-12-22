import type { CardAnswer } from "@moonvane/core/protocol";
import { useCallback, useRef, useState } from "react";
import type { Waiting } from "../../shared/cards.js";

export type QueueAnswer = CardAnswer | { surfaceReply: string };

type Outbox = {
  /** Puts an answer or surface reply in main's outbox; null when it no longer waits. */
  hold: (item: Waiting, answer: QueueAnswer) => Promise<number | null>;
  /** Takes an answer back; false when it has left already. */
  undo: (cardId: string) => Promise<boolean>;
};

/**
 * The window's side of Needs you's outbox, which main holds (src/main/needs-you/needs-you.ts) so that closing or quitting can't lose
 * an answer. `said` is the line Needs you announces; a failure also goes to `onFailure`, which the window shows
 * wherever the user is.
 */
export function useOutbox(outbox: Outbox, sessionName: (id: string) => string, onFailure: (message: string) => void) {
  const [said, setSaid] = useState("");
  const latest = useRef({ outbox, sessionName, onFailure });
  latest.current = { outbox, sessionName, onFailure };

  const failed = useCallback((why: string) => {
    setSaid(why);
    latest.current.onFailure(why);
  }, []);

  const put = useCallback(
    (item: Waiting, answer: QueueAnswer) => {
      const where = latest.current.sessionName(item.sessionId);
      latest.current.outbox.hold(item, answer).then(
        (wait) =>
          wait === null
            ? failed(`Not sent: the card in ${where} was already answered or closed.`)
            : setSaid(
                wait === 0
                  ? `Your answer went to ${where}.`
                  : `Your answer goes to ${where} in ${wait / 1000} seconds. U undoes it.`,
              ),
        (err: unknown) => failed(`Not sent: ${err instanceof Error ? err.message : String(err)}`),
      );
    },
    [failed],
  );

  /** Takes an answer back; resolves true when its card waits again, so the caller can open it. */
  const undo = useCallback(
    async (cardId: string) => {
      try {
        if (await latest.current.outbox.undo(cardId)) {
          setSaid("Undone. The card is open again.");
          return true;
        }
        failed("Too late to undo: that answer has left.");
      } catch (err) {
        failed(`Couldn't undo: ${err instanceof Error ? err.message : String(err)}`);
      }
      return false;
    },
    [failed],
  );

  return { said, put, undo };
}
