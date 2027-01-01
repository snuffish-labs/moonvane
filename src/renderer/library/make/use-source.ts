// The source of a draft while you change it (plan LB11). What you type is kept in the draft as you go, and what Claude
// draws meanwhile comes into the field.

import { useCallback, useEffect, useRef, useState } from "react";
import type { TemplateDraftsBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";

/** How long you stop typing before the draft is written. */
const PAUSE = 400;

/**
 * `kept` is what the draft's file holds, undefined until it is read. `text` is what the field shows: that, or what you
 * typed since. `over` is what you typed last when Claude drew something else in its place before it could be drawn.
 */
export function useSource(
  bridge: Pick<TemplateDraftsBridge, "write">,
  id: string,
  kept: string | undefined,
  isWhole: (text: string) => boolean,
  /** Says that what you typed last couldn't be kept once the view is gone. */
  onLost: (why: string) => void,
  shown: boolean,
) {
  const [mine, setMine] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** What you typed and the draft doesn't hold yet, and the write that is under way. */
  const waits = useRef<string | null>(null);
  const writing = useRef<Promise<void>>(Promise.resolve());
  const underWay = useRef(0);
  /** Text of yours in the draft that can't be drawn: the session has none of it. */
  const broken = useRef<string | null>(null);

  /** Writes what waits, and resolves once the draft holds it. Rejects when it can't be kept. */
  const flush = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const text = waits.current;
    if (text === null) return writing.current;
    waits.current = null;
    // In turn, so an earlier text is never written over a later one.
    underWay.current += 1;
    const done = writing.current
      .catch(() => undefined)
      .then(() => bridge.write(id, text))
      .finally(() => {
        underWay.current -= 1;
      });
    writing.current = done;
    return done;
  }, [bridge, id]);

  const write = (text: string) => {
    setMine(text);
    setOver(null);
    setError(null);
    waits.current = text;
    broken.current = isWhole(text) ? null : text;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () => void flush().catch((err: unknown) => setError(`Couldn't keep the draft: ${errorText(err)}`)),
      PAUSE,
    );
  };

  // The draft changed: it holds what you typed by now, or Claude drew in it since.
  useEffect(() => {
    if (kept === undefined || waits.current !== null || underWay.current > 0) return;
    if (broken.current !== null && kept !== broken.current) {
      setOver(broken.current);
      broken.current = null;
    }
    setMine(null);
  }, [kept]);

  // Elsewhere you can change the same draft, and that isn't Claude drawing over what you left here.
  useEffect(() => {
    if (!shown) broken.current = null;
  }, [shown]);

  // The draft is kept as you go, also when you go elsewhere in the middle of a line.
  const lost = useRef(onLost);
  lost.current = onLost;
  useEffect(
    () => () => void flush().catch((err: unknown) => lost.current(`Couldn't keep the draft: ${errorText(err)}`)),
    [flush],
  );
  return { text: mine ?? kept ?? "", write, flush, error, over };
}
