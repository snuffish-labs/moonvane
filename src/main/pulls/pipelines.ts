// The runs of your pipelines for MoonVane's page (plan PI1, PA2): GitHub's and Azure DevOps' each as its own list,
// a run's jobs, log and failure explanation, plus re-running, cancelling and triggering runs.

import { type AzureDevOps, SignInRefused, Unreachable } from "@moonvane/azure-devops";
import type { Kept } from "@moonvane/azure-devops/protocol";
import { isObject } from "@moonvane/core/json-file";
import { Offline } from "@moonvane/github";
import { isIssue } from "@moonvane/github/protocol";
import type { PipelineRun, PipelineRunAsk, RunKey } from "@moonvane/pulls/protocol";
import type { BothRuns } from "../../shared/ipc.js";

const NO_TROUBLE = { error: null, signInRefused: false, offline: false, next: null } as const;

type Host = Pick<
  AzureDevOps,
  "runs" | "lastRuns" | "jobs" | "runLog" | "explainRun" | "rerunRun" | "cancelRun" | "runnablePipelines" | "triggerRun"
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

/** Validates a manual pipeline run request (plan PA2). */
function runAskOf(value: unknown): PipelineRunAsk {
  const { organization, project, pipelineId, branch, inputs } = isObject(value) ? value : {};
  if (typeof organization !== "string" || typeof project !== "string" || !Number.isSafeInteger(pipelineId))
    throw new Error("A pipeline run needs its organization, its project and its pipeline id");
  if (typeof branch !== "string" || !branch.trim() || /\s|\.\./.test(branch))
    throw new Error("A pipeline run needs a branch name");
  if (inputs !== undefined) {
    if (!isObject(inputs) || Object.values(inputs).some((v) => typeof v !== "string"))
      throw new Error("Pipeline inputs must be text values");
    const clean = Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, String(v)]));
    return { organization, project, pipelineId: Number(pipelineId), branch: branch.trim(), inputs: clean };
  }
  return { organization, project, pipelineId: Number(pipelineId), branch: branch.trim() };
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
  handle("pipelines:rerun", (value) => {
    const { run, host } = ask(value);
    return host.rerunRun(run);
  });
  handle("pipelines:cancel", (value) => {
    const { run, host } = ask(value);
    return host.cancelRun(run);
  });
  handle("pipelines:definitions", async () => {
    const [azure, onGitHub] = await Promise.all([
      devOps.runnablePipelines().catch(() => []),
      gitHub.runnablePipelines().catch(() => []),
    ]);
    return [...azure, ...onGitHub];
  });
  handle("pipelines:run", (value) => {
    const req = runAskOf(value);
    const host = isIssue(req) ? gitHub : devOps;
    return host.triggerRun(req);
  });
}
