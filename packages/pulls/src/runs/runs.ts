// What a pipeline ran, in the shape both hosts share (issue #2411): GitHub's workflow runs and Azure Pipelines' builds.

/** `skipped`: nothing in it ran. */
export type RunState = "queued" | "running" | "passed" | "failed" | "cancelled" | "skipped";

/** What finds a run on its host. `organization` is on GitHub the repository by its full name, as a failed build's is. */
export type RunKey = { organization: string; project: string; id: number };

/** One run of a pipeline, whoever started it. Times are ISO, and null before they come. */
export type PipelineRun = RunKey & {
  repositoryId: string;
  repository: string;
  /** The pipeline's id, which stays the same when it is renamed. */
  pipelineId: number;
  pipeline: string;
  /** What people call the run by: its number on GitHub, its name in Azure Pipelines. */
  number: string;
  /** What it ran for: the commit's or the pull request's title, or its pipeline when the host gives neither. */
  title: string;
  /** Null for a pull request's build whose source the host doesn't say. */
  branch: string | null;
  /** What tells a fork's branch from the repository's own one with the same name; null for its own. */
  fork: string | null;
  /** It ran on the branch the others start from. */
  onDefault: boolean;
  pull: number | null;
  /** Who started it, or whose push did. */
  by: string;
  scheduled: boolean;
  /** Null when it hasn't been settled yet, as for a build that waits. */
  commit: string | null;
  state: RunState;
  /** How many of its jobs have ended, while it runs. */
  jobs: { done: number; of: number } | null;
  /** The step it failed in, or the job when none of its steps did; null for one that didn't fail, or while that isn't known. */
  failedIn: string | null;
  queued: string;
  started: string | null;
  finished: string | null;
  /** Milliseconds it stood still for an approval or a check, no job running; 0 while it runs, or until that is known. */
  waited: number;
  /** The run's page where it ran. */
  url: string;
};

/** What a read of the runs brought, the last asked for first. `at`: when, ISO. `missing`: what was left out, and why. */
export type RunsRead = { at: string; runs: PipelineRun[]; missing: string[] };

/** `log`: whether it can be read now; a host may have none before the part ends. */
export type RunPart = {
  id: string;
  name: string;
  state: RunState;
  started: string | null;
  finished: string | null;
  log: boolean;
};

/** One job of a run, with its steps in the order they run. */
export type RunJob = RunPart & { steps: RunPart[] };

/** A run's jobs, and whether Settings lets Claude read their logs. */
export type RunDetails = { jobs: RunJob[]; claudeReads: boolean };

/** The log of the step or job called `name`: its end, or the lines around its errors; `cut` when there is more. */
export type RunLog = { name: string; log: string; cut: boolean };

/** One input or template parameter accepted when starting a pipeline by hand (plan PA2). */
export type PipelineInput = {
  name: string;
  description?: string;
  required?: boolean;
  default?: string;
  type: "string" | "boolean" | "choice" | "number";
  options?: string[];
};

/** A pipeline that can be started by hand from Work › Pipelines (plan PA2). */
export type PipelineDefinition = {
  /** On GitHub: `owner/repo`; in Azure DevOps: organization name. */
  organization: string;
  /** On GitHub: repository name; in Azure DevOps: project name. */
  project: string;
  repository: string;
  pipelineId: number;
  name: string;
  /** Branch suggested first in the Run pipeline sheet (without `refs/heads/`). */
  defaultBranch: string;
  /** Inputs or template parameters declared by the pipeline. */
  inputs: PipelineInput[];
};

/** What starts a pipeline by hand (plan PA2). */
export type TriggerPipeline = {
  organization: string;
  project: string;
  pipelineId: number;
  branch: string;
  inputs: Record<string, string>;
};

/** Jobs that ended out of all of them. */
export const jobsDone = (jobs: readonly RunJob[]) => ({
  done: jobs.filter((j) => j.state !== "queued" && j.state !== "running").length,
  of: jobs.length,
});

/** Whether the run hasn't ended. */
export const isGoing = ({ state }: Pick<PipelineRun, "state">) => state === "queued" || state === "running";

/** What says why a run failed: the first job to fail, and the step it failed in, if one did. */
export function failedPart(jobs: readonly RunJob[]): { job: RunJob; step: RunPart | null } | null {
  const [job] = jobs
    .filter((j) => j.state === "failed")
    .sort((a, b) => (a.finished ?? "").localeCompare(b.finished ?? ""));
  return job ? { job, step: job.steps.find((s) => s.state === "failed") ?? null } : null;
}

/** The name of the step a run failed in, or of the job. */
export function failedName(jobs: readonly RunJob[]): string | null {
  const part = failedPart(jobs);
  return part && (part.step ?? part.job).name;
}

/** A run in a map: on its host it keeps this when it is tried again. */
export const runKey = ({ organization, project, id }: RunKey): string => `${organization} ${project} ${id}`;

/** The runs of several reads, each once, the last asked for first. */
export function mergeRuns(runs: readonly PipelineRun[]): PipelineRun[] {
  const each = new Map(runs.map((r) => [runKey(r), r]));
  return [...each.values()].sort((a, b) => b.queued.localeCompare(a.queued) || b.id - a.id);
}

/** The branches GitHub makes for a merge queue: one for each try, `gh-readonly-queue/main/pr-12-…`. */
const QUEUE = /^gh-readonly-queue\/(.+)\/[^/]+$/;
/** The branch whose merge queue the run was for; null for one outside a queue. */
export const queueOf = ({ branch }: Pick<PipelineRun, "branch">): string | null =>
  QUEUE.exec(branch ?? "")?.[1] ?? null;

/** Where a run stands instead of an earlier one: its pipeline on its branch, or in a merge queue. */
const lineOf = (run: PipelineRun) => {
  const queue = queueOf(run);
  const branch = queue === null ? (run.branch ?? `!${run.pull}`) : `queue ${queue}`;
  return JSON.stringify([run.organization, run.project, run.repositoryId, run.pipelineId, branch, run.fork]);
};

/** How each pipeline went last on each branch: its last run that passed or failed, the last asked for first. */
export function lastOfEach(runs: readonly PipelineRun[]): PipelineRun[] {
  const lines = new Set<string>();
  // One that was cancelled or skipped says nothing of whether the code is right, so the one before it stands.
  return mergeRuns(runs.filter((r) => r.state === "passed" || r.state === "failed")).filter((r) => {
    const line = lineOf(r);
    if (lines.has(line)) return false;
    lines.add(line);
    return true;
  });
}

/** The runs whose jobs say more in the list: those that go on, and the failures that still stand. */
export function worthAsking(runs: readonly PipelineRun[]): Set<PipelineRun> {
  return new Set([
    ...runs.filter((r) => r.state === "running"),
    ...lastOfEach(runs).filter((r) => r.state === "failed"),
  ]);
}
