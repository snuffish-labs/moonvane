// Where a feature's demonstration is (plan TR7 and TR17): it plays by itself, one step after another, until you pause it
// or take the example over.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Pace } from "../../shared/example.js";

/** How long a step's sentence takes to read, which starts with the step, and how long what it did stands at least. */
const READ_MS = 3500;
const LOOK_MS = 1700;

/** What the bar over the example says of it. */
export type PlayState = "playing" | "paused" | "played" | "yours";

export type Play = {
  /** The step to show, from 1. */
  step: number;
  /** Each step's sentence. */
  says: readonly string[];
  /** Goes up with every start from the beginning. The app can't step backwards, so Back is one too. */
  run: number;
  state: PlayState;
  /** How the example does the step. */
  pace: Pace;
  /** You pressed on it while it was shown, so it asks how to go on. */
  asks: boolean;
  /** Whether → has something to do: a step after this one, or the rest of this one. */
  hasNext: boolean;
  again: () => void;
  back: () => void;
  next: () => void;
  /** Holds it where it is, also in the middle of a step, and asks how to go on. */
  pause: () => void;
  goOn: () => void;
  /** The example is at `step`. */
  onReached: () => void;
  /** The example is no longer where its steps left it: the user went into it, or it stopped. */
  onTaken: () => void;
};

type At = {
  step: number;
  run: number;
  /** When the step began. */
  since: number;
  playing: boolean;
  reached: boolean;
  /** The rest of the step is done at once. */
  skipped: boolean;
  asks: boolean;
  taken: boolean;
};

/** A step at its start. */
const from = (step: number, run: number, playing: boolean): At => ({
  ...{ step, run, playing, since: Date.now() },
  ...{ reached: false, skipped: false, asks: false, taken: false },
});

/** Whether nothing may advance by itself. */
const isReduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function usePlay(says: readonly string[]): Play {
  const [at, setAt] = useState<At>(() => from(1, 0, !isReduced()));
  const last = says.length;
  const waits = at.playing && at.reached && !at.asks && at.step < last;
  const { since } = at;
  useEffect(() => {
    if (!waits) return;
    // Settings may have been changed since it began to play.
    const next = setTimeout(
      () => setAt((was) => (isReduced() ? { ...was, playing: false } : from(was.step + 1, was.run, true))),
      Math.max(LOOK_MS, since + READ_MS - Date.now()),
    );
    return () => clearTimeout(next);
  }, [waits, since]);
  // The view is hidden while another stands over it, as Settings can, and in a hidden frame no step finds what it needs. A
  // step that was under way then takes a new example.
  const wasShown = useRef(false);
  useEffect(() => {
    if (wasShown.current) setAt((was) => (was.reached ? was : { ...was, run: was.run + 1 }));
    wasShown.current = true;
  }, []);
  const again = useCallback(() => setAt((was) => from(1, was.run + 1, !isReduced())), []);
  const back = useCallback(() => setAt((was) => (was.step === 1 ? was : from(was.step - 1, was.run + 1, false))), []);
  const next = useCallback(
    () =>
      setAt((was) => {
        // The first step mostly does nothing, and until it is reached the example is still starting.
        if (was.step > 1 && !was.reached && !was.skipped && !was.taken)
          return { ...was, playing: false, skipped: true, asks: false };
        if (was.step === last) return was;
        // What was done in the example may be in the way of the next step, so that takes a new one.
        return from(was.step + 1, was.taken ? was.run + 1 : was.run, false);
      }),
    [last],
  );
  const onReached = useCallback(() => setAt((was) => ({ ...was, reached: true })), []);
  const onTaken = useCallback(() => setAt((was) => ({ ...was, playing: false, asks: false, taken: true })), []);
  const pause = useCallback(() => setAt((was) => ({ ...was, asks: true })), []);
  const goOn = useCallback(() => {
    // With less motion the next step is what going on means.
    if (isReduced() && at.reached) next();
    else setAt((was) => ({ ...was, playing: !isReduced(), asks: false }));
  }, [at.reached, next]);
  const { step, run, asks } = at;
  const pace = paceOf(at);
  const state = stateOf(at, last);
  const hasNext = step < last || (step > 1 && !at.reached && !at.skipped && !at.taken);
  return useMemo(
    () => ({ step, says, run, state, pace, asks, hasNext, again, back, next, pause, goOn, onReached, onTaken }),
    [step, says, run, state, pace, asks, hasNext, again, back, next, pause, goOn, onReached, onTaken],
  );
}

function paceOf({ taken, asks, skipped }: At): Pace {
  if (taken) return "yours";
  if (asks) return "hold";
  return skipped ? "skip" : "act";
}

function stateOf({ taken, asks, reached, playing, step }: At, last: number): PlayState {
  if (taken) return "yours";
  if (reached && step === last) return "played";
  return asks || (reached && !playing) ? "paused" : "playing";
}
