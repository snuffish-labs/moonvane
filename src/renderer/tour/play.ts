// Where a feature's demonstration is (plan TR7): it plays by itself, one step after another, until you take over.

import { useCallback, useEffect, useMemo, useState } from "react";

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
  /** The user went into the example, and it may be anywhere from now on. */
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
    const next = setTimeout(() => setAt((was) => ({ ...was, step: was.step + 1, reached: false })), READ_MS);
    return () => clearTimeout(next);
  }, [waits]);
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
        // What the user did in the example may be in the way of the next step, so that takes a new one.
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
