// The one thing Claude does for the New plan sheet at a time: draft the plan, or change it.

import { useEffect, useRef } from "react";

export type Claude = {
  /** Has Claude do `work`; one of the three is called, unless `stop` came first. `stopped`: main stopped it itself. */
  ask<T>(work: Promise<T | null>, done: (answer: T) => void, failed: (err: unknown) => void, stopped: () => void): void;
  /** Stops it, and drops an answer already on its way. */
  stop(): void;
};

/** `cancel` stops Claude in main; closing the sheet does too. */
export function useClaude(cancel: () => void): Claude {
  const running = useRef<object | null>(null);
  const stop = () => {
    if (!running.current) return;
    running.current = null;
    cancel();
  };
  const latest = useRef(stop);
  latest.current = stop;
  useEffect(() => () => latest.current(), []);
  return {
    stop,
    ask(work, done, failed, stopped) {
      const mine = {};
      running.current = mine;
      const ended = (then: () => void) => {
        if (running.current !== mine) return;
        running.current = null;
        then();
      };
      work.then(
        (answer) => ended(() => (answer === null ? stopped() : done(answer))),
        (err: unknown) => ended(() => failed(err)),
      );
    },
  };
}
