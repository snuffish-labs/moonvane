// The runs of your pipelines for MoonVane's page (plan PI1, PA2): GitHub's and Azure DevOps' each as its own list, a
// run's jobs, logs, why it failed, and explicit user-confirmed actions (re-run, cancel, manual trigger).

import { type AzureDevOps, SignInRefused, Unreachable } from "@moonvane/azure-devops";
import type { Kept } from "@moonvane/azure-devops/protocol";
import { isObject } from "@moonvane/core/json-file";
import { Offline } from "@moonvane/github";
import { isIssue } from "@moonvane/github/protocol";
import type { PipelineDefinition, PipelineRun, RunKey, TriggerPipeline } from "@moonvane/pulls/protocol";
import type { BothRuns } from "../../shared/ipc.js";

const NO_TROUBLE = { error: null, signInRefused: false, offline: false, next: null } as const;

type Host = Pick<
  AzureDevOps,
  | "runs"
  | "lastRuns"
  | "jobs"
  | "runLog"
  | "explainRun"
  | "rerunRun"
  | "cancelRun"
  | "pipelineDefinitions"
  | "triggerPipeline"
>;

/** What a host's runs are now, or as last read and why they couldn't be read since. */
async function listOf(name: string, host: Pick<Host, "runs" | "lastRuns">): Promise<Kept<PipelineRun>> {
  const listed = ({ at, runs, missing }: NonNullable<ReturnType<Host["lastRuns"]>>) => ({
    ...{ state: "synced" as const, at, items: runs },
    failures: missing.length === 0 ? [] : [{ organization: name, error: missing.join(" "), partial: true }],
  });
  try {
    const read = await host.runs();
    return read ? { ...listed(read), ...NO_TROUBLE } : { state: "signed-out" };
  } catch (err) {
    const trouble = {
      error: err instanceof Error ? err.message : String(err),
      signInRefused: err instanceof SignInRefused,
      offline: err instanceof Unreachable || err instanceof Offline,
      next: null,
    };
    const last = host.lastRuns();
    return last ? { ...listed(last), ...trouble } : { state: "failed", ...trouble };
  }
}

function runKeyOf(value: unknown): RunKey {
  const { organization, project, id } = isObject(value) ? value : {};
  if (typeof organization !== "string" || typeof project !== "string" || !Number.isSafeInteger(id))
    throw new Error("A run needs its organization, its project and its number");
  return { organization, project, id: Number(id) };
}

/** A job's or a step's id: a number on GitHub, a GUID in Azure DevOps. It goes into an address. */
function partOf(value: unknown): string {
  if (typeof value !== "string" || !/^[\w-]+$/.test(value)) throw new Error("A job and a step go by their ids");
  return value;
}

function triggerOf(value: unknown): TriggerPipeline {
  const { organization, project, pipelineId, branch, inputs } = isObject(value) ? value : {};
  if (
    typeof organization !== "string" ||
    organization === "" ||
    typeof project !== "string" ||
    project === "" ||
    !Number.isSafeInteger(pipelineId) ||
    Number(pipelineId) <= 0
  ) {
    throw new Error("Starting a pipeline needs its organization, project and pipeline id");
  }
  if (typeof branch !== "string" || branch.trim() === "" || /[\r\n\0\s]/.test(branch)) {
    throw new Error("Starting a pipeline needs a branch name");
  }
  const cleanInputs: Record<string, string> = {};
  if (inputs !== undefined) {
    if (!isObject(inputs)) throw new Error("Pipeline inputs must be a map of strings");
    for (const [key, val] of Object.entries(inputs)) {
      if (typeof val !== "string") throw new Error(`Pipeline input "${key}" must be a string`);
      cleanInputs[key] = val;
    }
  }
  return { organization, project, pipelineId: Number(pipelineId), branch, inputs: cleanInputs };
}

export function servePipelines(deps: {
  handle: (channel: string, fn: (...args: unknown[]) => unknown) => void;
  devOps: Host;
  gitHub: Host;
  /** Settles once the window can be seen: the page asks again and again, also while nobody is there to look. */
  seen: () => Promise<void>;
}): void {
  const { handle, devOps, gitHub, seen } = deps;
  const ask = (value: unknown) => {
    const run = runKeyOf(value);
    return { run, host: isIssue(run) ? gitHub : devOps };
  };
  handle("pipelines:runs", async (): Promise<BothRuns> => {
    await seen();
    const [azure, onGitHub] = await Promise.all([listOf("Azure DevOps", devOps), listOf("GitHub", gitHub)]);
    return { azure, gitHub: onGitHub };
  });
  handle("pipelines:jobs", (value) => {
    const { run, host } = ask(value);
    return host.jobs(run);
  });
  handle("pipelines:log", (value, job, step) => {
    const { run, host } = ask(value);
    return host.runLog(run, partOf(job), step === null ? null : partOf(step));
  });
  handle("pipelines:explain", (value, job, step) => {
    const { run, host } = ask(value);
    return host.explainRun(run, partOf(job), step === null ? null : partOf(step));
  });
  handle("pipelines:rerun", (value, failedOnly) => {
    const { run, host } = ask(value);
    return host.rerunRun(run, Boolean(failedOnly));
  });
  handle("pipelines:cancel", (value) => {
    const { run, host } = ask(value);
    return host.cancelRun(run);
  });
  handle("pipelines:definitions", async (): Promise<PipelineDefinition[]> => {
    const [azure, onGitHub] = await Promise.all([
      devOps.pipelineDefinitions().catch(() => [] as PipelineDefinition[]),
      gitHub.pipelineDefinitions().catch(() => [] as PipelineDefinition[]),
    ]);
    return [...onGitHub, ...azure].sort(
      (a, b) => a.repository.localeCompare(b.repository) || a.name.localeCompare(b.name),
    );
  });
  handle("pipelines:trigger", (value) => {
    const req = triggerOf(value);
    const host = isIssue({ organization: req.organization }) ? gitHub : devOps;
    return host.triggerPipeline(req);
  });
}
