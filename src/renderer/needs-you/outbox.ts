import type { CardAnswer } from "@moonvane/core/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Waiting } from "../../shared/cards.js";
import { chipsNow, isKey } from "../bound-keys.js";
import { errorText } from "../error-text.js";

export type QueueAnswer = CardAnswer | { surfaceReply: string };

type Outbox = {
  /** Puts an answer or surface reply in main's outbox; null when it no longer waits. */
  hold: (item: Waiting, answer: QueueAnswer) => Promise<number | null>;
  /** Takes an answer back; false when it has left already. */
  undo: (cardId: string) => Promise<boolean>;
  /** Sends a held answer now, if it is still held. */
  send: (item: Waiting) => Promise<void>;
};

/** Keys that do nothing by themselves, and Tab, which may be on its way to Undo. */
const NOT_YET = /^(Shift|Control|Alt|AltGraph|Meta|CapsLock|NumLock|ScrollLock|Fn|FnLock|Tab|ContextMenu)$/;

/** Whether this is a new press or click that moves on from the last answer: no more of the last one, and no way back. */
function movesOn(e: Event): boolean {
  const on = e.target instanceof Element ? e.target : null;
  // Main decides what quitting does with an answer: an Allow it cuts off is never sent.
  if (on?.closest(".kd-quit, .kd-quit-waits")) return false;
  // A double-click's second click is part of the click that answered.
  if (e instanceof MouseEvent) return e.detail < 2;
  if (!(e instanceof KeyboardEvent) || e.repeat || NOT_YET.test(e.key)) return false;
  const withKey = e.metaKey || e.ctrlKey;
  if (withKey && e.key.toLowerCase() === "q") return false;
  // The answered row's menu has Undo: ⇧F10 opens it, and its keys walk it.
  if ((e.shiftKey && e.key === "F10") || on?.closest('[role="menu"]')) return false;
  // Its click comes after it, and counts then.
  if (!withKey && /^(Enter| )$/.test(e.key) && on?.closest("button, a[href]")) return false;
  // Where U can't undo it does nothing, unless it is text.
  return !isKey(e, "queue.undo");
}

/**
 * The window's side of Needs you's outbox, which main holds (src/main/needs-you/needs-you.ts) so that closing or quitting can't lose
 * an answer. An answer put here goes at your next press or click, unless that takes it back, and otherwise when main's
 * undo window ends. `sending` is what main holds now. `said` is the line Needs you announces, which goes with the answer it is
 * about; a failure also goes to `onFailure`, which the window shows wherever the user is.
 */
export function useOutbox(
  outbox: Outbox,
  sending: readonly Waiting[],
  sessionName: (id: string) => string,
  onFailure: (message: string) => void,
) {
  const [said, setSaid] = useState("");
  const latest = useRef({ outbox, sessionName, onFailure });
  latest.current = { outbox, sessionName, onFailure };

  // The answers put here since the last press, and whether main has listed each yet. One from the phone isn't among them:
  // it keeps its whole undo window.
  const unsent = useRef(new Map<Waiting, boolean>());

  // The answer `said` is about while it can be undone, and whether main has listed it yet.
  const about = useRef<{ item: Waiting; listed: boolean } | null>(null);
  useEffect(() => {
    const isHeld = (item: Waiting) => sending.some((w) => w.sessionId === item.sessionId && w.card.id === item.card.id);
    for (const [item, listed] of unsent.current) {
      if (isHeld(item)) unsent.current.set(item, true);
      // It left, or the phone took it back and may answer the card itself.
      else if (listed) unsent.current.delete(item);
    }
    const now = about.current;
    if (!now) return;
    if (isHeld(now.item)) now.listed = true;
    else if (now.listed) {
      about.current = null;
      setSaid("");
    }
  }, [sending]);

  const failed = useCallback((why: string) => {
    about.current = null;
    setSaid(why);
    latest.current.onFailure(why);
  }, []);

  useEffect(() => {
    const onPress = (e: Event) => {
      // Read before the press does its own work, so the press that answers doesn't send that same answer.
      const before = [...unsent.current.keys()];
      if (before.length === 0 || !movesOn(e)) return;
      // Sent after it, so U and Undo take theirs back first.
      setTimeout(() => {
        for (const item of before) {
          if (!unsent.current.delete(item)) continue;
          if (about.current?.item === item) {
            about.current = null;
            setSaid("");
          }
          latest.current.outbox.send(item).catch((err: unknown) => failed(`Not sent yet: ${errorText(err)}`));
        }
      });
    };
    window.addEventListener("keydown", onPress, true);
    window.addEventListener("click", onPress, true);
    return () => {
      window.removeEventListener("keydown", onPress, true);
      window.removeEventListener("click", onPress, true);
    };
  }, [failed]);

  const put = useCallback(
    (item: Waiting, answer: QueueAnswer) => {
      unsent.current.set(item, false);
      about.current = { item, listed: false };
      const where = latest.current.sessionName(item.sessionId);
      latest.current.outbox.hold(item, answer).then(
        (wait) => {
          if (wait === null) {
            unsent.current.delete(item);
            return failed(`Not sent: the card in ${where} was already answered or closed.`);
          }
          if (wait > 0) {
            // A press that came before main's reply has sent it already.
            if (!unsent.current.has(item)) return;
            return setSaid(
              `Your answer goes to ${where} at your next press, or in ${wait / 1000} seconds. ${chipsNow()("queue.undo")} undoes it.`,
            );
          }
          unsent.current.delete(item);
          // It leaves right away, and this line is about that, so it stays.
          if (about.current?.item === item) about.current = null;
          setSaid(`Your answer went to ${where}.`);
        },
        (err: unknown) => {
          unsent.current.delete(item);
          failed(`Not sent: ${errorText(err)}`);
        },
      );
    },
    [failed],
  );

  /** Takes an answer back; resolves true when its card waits again, so the caller can open it. */
  const undo = useCallback(
    async (cardId: string) => {
      about.current = null;
      for (const item of unsent.current.keys()) if (item.card.id === cardId) unsent.current.delete(item);
      try {
        if (await latest.current.outbox.undo(cardId)) {
          setSaid("Undone. The card is open again.");
          return true;
        }
        failed("Too late to undo: that answer has left.");
      } catch (err) {
        failed(`Couldn't undo: ${errorText(err)}`);
      }
      return false;
    },
    [failed],
  );

  return { said, put, undo };
}
