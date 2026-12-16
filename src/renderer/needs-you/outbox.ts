import type { CardAnswer } from "@kladler/core/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Waiting } from "../../needs-you.js";

/** How long an answer waits before it leaves, so Undo can take it back (docs/design/README.md, "Answers"). */
export const OUTBOX_MS = 8000;

type Answer = (item: Waiting, answer: CardAnswer) => Promise<boolean>;

interface Held {
  item: Waiting;
  answer: CardAnswer;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Needs you's outbox, held by the window so it outlives the view: an answer waits OUTBOX_MS, folded with Undo, then
 * goes to `answer`. A sent card stays hidden until main's queue drops it, and a card that leaves the queue first takes
 * its answer with it. `said` is the line Needs you announces; a failure also goes to `onFailure`, which the window
 * shows wherever the user is.
 */
export function useOutbox(
  queue: readonly Waiting[],
  answer: Answer,
  sessionName: (id: string) => string,
  onFailure: (message: string) => void,
) {
  const held = useRef(new Map<string, Held>());
  const [pending, setPending] = useState<readonly Waiting[]>([]);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [said, setSaid] = useState("");
  const latest = useRef({ answer, sessionName, onFailure });
  latest.current = { answer, sessionName, onFailure };

  const release = useCallback((id: string) => {
    const h = held.current.get(id);
    if (h) clearTimeout(h.timer);
    held.current.delete(id);
    setPending([...held.current.values()].map((x) => x.item));
    return h;
  }, []);

  const deliver = useCallback(async (item: Waiting, a: CardAnswer) => {
    const { answer: send, sessionName: name, onFailure: fail } = latest.current;
    const where = name(item.sessionId);
    const failed = (why: string) => {
      setSent((s) => without(s, item.card.id));
      setSaid(why);
      fail(why);
    };
    try {
      if (await send(item, a)) setSaid(`Answered in ${where}.`);
      else failed(`Not sent: the card in ${where} was already answered or closed.`);
    } catch (err) {
      failed(`Not sent: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, []);

  const put = useCallback(
    (item: Waiting, a: CardAnswer) => {
      const id = item.card.id;
      const timer = setTimeout(() => {
        release(id);
        setSent((s) => new Set(s).add(id));
        void deliver(item, a);
      }, OUTBOX_MS);
      held.current.set(id, { item, answer: a, timer });
      setPending([...held.current.values()].map((x) => x.item));
      setSaid(`Your answer goes to ${latest.current.sessionName(item.sessionId)} in 8 seconds. U undoes it.`);
    },
    [release, deliver],
  );

  /** Takes an answer back; true when its card still waits, so the caller can open it. */
  const undo = useCallback(
    (id: string) => {
      if (!release(id)) return false;
      setSaid("Undone. The card is open again.");
      return true;
    },
    [release],
  );

  // A card that leaves the queue (answered in the chat, its session ended) takes its held answer with it.
  useEffect(() => {
    const ids = new Set(queue.map((w) => w.card.id));
    for (const [id, h] of held.current) {
      if (ids.has(id)) continue;
      release(id);
      const why = `Not sent: the card in ${latest.current.sessionName(h.item.sessionId)} closed before your answer left.`;
      setSaid(why);
      latest.current.onFailure(why);
    }
    setSent((s) => {
      const kept = new Set([...s].filter((id) => ids.has(id)));
      return kept.size === s.size ? s : kept;
    });
  }, [queue, release]);

  // Closing the window ends the timers, and the user meant these answers: they leave now. The page is going, so their
  // result can't be shown; a card that didn't take its answer is waiting again at the next launch.
  useEffect(() => {
    const flush = () => {
      for (const [id, h] of held.current) {
        clearTimeout(h.timer);
        held.current.delete(id);
        void latest.current.answer(h.item, h.answer);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  const hidden = (id: string) => sent.has(id) || pending.some((w) => w.card.id === id);
  return { pending, waiting: queue.filter((w) => !hidden(w.card.id)), said, put, undo };
}

function without(s: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(s);
  next.delete(id);
  return next;
}
