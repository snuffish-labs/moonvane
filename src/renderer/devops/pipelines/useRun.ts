// What the Pipelines tab reads of one run. Apart from `usePipelines`, which the window loads as it starts.

import type { BuildCause, CauseState } from "@moonvane/azure-devops/protocol";
import { isGoing, type PipelineRun, type RunDetails, type RunLog, runKey } from "@moonvane/pulls/protocol";
import { useEffect, useRef, useState } from "react";
import type { PipelinesBridge } from "../../../shared/ipc.js";
import { errorText } from "../../error-text.js";
import type { Part } from "./groups.js";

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
