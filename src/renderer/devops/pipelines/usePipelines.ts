import type { Kept } from "@moonvane/azure-devops/protocol";
import { isGoing, type PipelineRun } from "@moonvane/pulls/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PipelinesBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";
import { bothRuns } from "../host.js";

/** How often the runs are read while you look at them and one goes on, and else. */
const WHILE_GOING = 15_000;
const WHILE_STILL = 60_000;

export type Runs = Kept<PipelineRun>;

/** The runs of both places. `reads`: how many reads have ended, for what is asked again with them. */
export type PipelinesRead = { bridge: PipelinesBridge; runs: Runs; reads: number; readNow: () => void };

/**
 * The runs of both places, read again and again, and sooner while you `look` at them. While the window can't be
 * seen, main keeps the answer until it can. `signedIn`: what MoonVane is signed in to, whose change reads them at once.
 */
export function usePipelines(bridge: PipelinesBridge, look: boolean, signedIn: string): PipelinesRead {
  const [{ runs, reads }, setRead] = useState<{ runs: Runs; reads: number }>({ runs: { state: "syncing" }, reads: 0 });
  const [asked, setAsked] = useState(0);
  const now = `${signedIn} ${asked}`;
  /** The last read: when it ended, and what it was asked for. */
  const last = useRef({ at: 0, now });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const readIn = (ms: number) => {
      if (ms > 0) timer = setTimeout(() => void read(), ms);
      else void read();
    };
    const read = async () => {
      const its: Runs = await bridge.runs().then(bothRuns, (err: unknown) => ({
        ...{ state: "failed", error: errorText(err), signInRefused: false, offline: false, next: null },
      }));
      if (over) return;
      last.current = { at: Date.now(), now };
      setRead((was) => ({ runs: its, reads: was.reads + 1 }));
      const goes = its.state === "synced" && its.items.some(isGoing);
      readIn(look && goes ? WHILE_GOING : WHILE_STILL);
    };
    // What was read a moment ago is still true when you start to look.
    const kept = look ? WHILE_GOING : WHILE_STILL;
    readIn(last.current.now === now ? last.current.at + kept - Date.now() : 0);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [bridge, look, now]);
  return { bridge, runs, reads, readNow: useCallback(() => setAsked((n) => n + 1), []) };
}
