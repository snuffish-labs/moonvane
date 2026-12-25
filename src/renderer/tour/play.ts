// Where a feature's demonstration is (plan TR7): it plays by itself, one step after another, until you take over.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** How long a step stands before the next, which is about how long its sentence takes to read. */
const READ_MS = 3500;

export type Play = {
  /** The step to show, from 1. */
  step: number;
  /** Each step's sentence. */
  says: readonly string[];
  /** Goes up with every start from the beginning. The app can't step backwards, so Back is one too. */
  run: number;
  again: () => void;
  back: () => void;
  next: () => void;
  /** The example is at `step`. */
  onReached: () => void;
  /** The example is no longer where its steps left it: the user went into it, or it stopped. */
  onTaken: () => void;
};

type At = { step: number; run: number; playing: boolean; reached: boolean; taken: boolean };

/** Whether nothing may advance by itself. */
const isReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function usePlay(says: readonly string[]): Play {
  const [at, setAt] = useState<At>(() => ({
    ...{ step: 1, run: 0, reached: false, taken: false },
    playing: !isReduced(),
  }));
  const last = says.length;
  const waits = at.playing && at.reached && at.step < last;
  useEffect(() => {
    if (!waits) return;
    // Settings may have been changed since it began to play.
    const next = setTimeout(
      () => setAt((was) => (isReduced() ? { ...was, playing: false } : { ...was, step: was.step + 1, reached: false })),
      READ_MS,
    );
    return () => clearTimeout(next);
  }, [waits]);
  // The view is hidden while another stands over it, as Settings can, and in a hidden frame no step finds what it needs. A
  // step that was under way then takes a new example.
  const wasShown = useRef(false);
  useEffect(() => {
    if (wasShown.current) setAt((was) => (was.reached ? was : { ...was, run: was.run + 1 }));
    wasShown.current = true;
  }, []);
  const again = useCallback(
    () => setAt((was) => ({ step: 1, run: was.run + 1, playing: !isReduced(), reached: false, taken: false })),
    [],
  );
  const back = useCallback(
    () =>
      setAt((was) =>
        was.step === 1 ? was : { step: was.step - 1, run: was.run + 1, playing: false, reached: false, taken: false },
      ),
    [],
  );
  const next = useCallback(
    () =>
      setAt((was) => {
        if (was.step === last) return was;
        // What was done in the example may be in the way of the next step, so that takes a new one.
        const run = was.taken ? was.run + 1 : was.run;
        return { step: was.step + 1, run, playing: false, reached: false, taken: false };
      }),
    [last],
  );
  const onReached = useCallback(() => setAt((was) => ({ ...was, reached: true })), []);
  const onTaken = useCallback(() => setAt((was) => ({ ...was, playing: false, taken: true })), []);
  const { step, run } = at;
  return useMemo(
    () => ({ step, says, run, again, back, next, onReached, onTaken }),
    [step, says, run, again, back, next, onReached, onTaken],
  );
}
