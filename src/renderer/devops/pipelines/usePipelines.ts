import type { BuildCause, CauseState, Kept } from "@moonvane/azure-devops/protocol";
import { isGoing, type PipelineRun, type RunDetails, type RunLog, runKey } from "@moonvane/pulls/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PipelinesBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";
import { bothRuns } from "../host.js";
import type { Part } from "./groups.js";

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

export type Loaded<T> = { state: "reading" } | { state: "read"; it: T } | { state: "failed"; error: string };

/**
 * What `ask` brings for `key`, asked again when that changes, and with the next of the `reads` when it failed; what was
 * read for the same `of` stays meanwhile.
 */
function useAsked<T>(of: string | null, key: string, reads: number, ask: () => Promise<T>, settle: number): Loaded<T> {
  const [got, setGot] = useState<{ of: string | null; its: Loaded<T> }>({ of: null, its: { state: "reading" } });
  const latest = useRef(ask);
  latest.current = ask;
  const [again, setAgain] = useState(0);
  const failed = useRef(false);
  failed.current = got.of === of && got.its.state === "failed";
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reads` says that the runs were read again.
  useEffect(() => {
    if (failed.current) setAgain((n) => n + 1);
  }, [reads]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` and `again` say when to ask again.
  useEffect(() => {
    if (of === null) return;
    let over = false;
    const set = (its: Loaded<T>) => over || setGot({ of, its });
    const timer = setTimeout(
      () =>
        latest.current().then(
          (it) => set({ state: "read", it }),
          (err: unknown) => set({ state: "failed", error: errorText(err) }),
        ),
      settle,
    );
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [of, key, again, settle]);
  return got.of === of ? got.its : { state: "reading" };
}

/** A run's jobs, read again at each read of the runs while it goes on. `settle`: how long a pick rests first. */
export const useJobs = (bridge: PipelinesBridge, run: PipelineRun, reads: number, settle: number) =>
  useAsked<RunDetails>(
    runKey(run),
    isGoing(run) ? `going ${reads}` : `${run.state} ${run.finished}`,
    reads,
    () => bridge.jobs(run),
    settle,
  );

/** The log of a part of a run, null for none. `stands`: how the part stands, since a log grows until it ends. */
export const useLog = (bridge: PipelinesBridge, run: PipelineRun, part: Part | null, stands: string, reads: number) =>
  useAsked<RunLog>(
    part && JSON.stringify([runKey(run), run.finished, part.job, part.step]),
    stands,
    reads,
    () => (part ? bridge.log(run, part.job, part.step) : Promise.reject(new Error("No part is picked"))),
    0,
  );

/** Why Claude thinks a part failed, once you have asked; kept while the run shows. */
export function useWhy(bridge: PipelinesBridge, run: PipelineRun) {
  const [causes, setCauses] = useState<Record<string, CauseState | undefined>>({});
  const keyOf = ({ job, step }: Part) => JSON.stringify([runKey(run), run.finished, job, step]);
  return {
    causeOf: (part: Part): CauseState | null => causes[keyOf(part)] ?? null,
    ask: (part: Part) => {
      const set = (cause: CauseState) => setCauses((was) => ({ ...was, [keyOf(part)]: cause }));
      set({ state: "reading" });
      bridge.explain(run, part.job, part.step).then(
        (cause: BuildCause) => set({ state: "read", cause }),
        (err: unknown) => set({ state: "failed", error: errorText(err) }),
      );
    },
  };
}
