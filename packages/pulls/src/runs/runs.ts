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
  /** What it ran for: the commit's or the pull request's title, or its number when the host gives neither. */
  title: string;
  /** Null for a pull request's build whose source the host doesn't say. */
  branch: string | null;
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
  queued: string;
  started: string | null;
  finished: string | null;
  /** The run's page where it ran. */
  url: string;
};

/** What a read of the runs brought, the last asked for first. `missing`: what was left out, and why. */
export type RunsRead = { runs: PipelineRun[]; missing: string[] };

/** `log`: whether it can be read now; a host may have none before the part ends. */
type RunPart = {
  id: string;
  name: string;
  state: RunState;
  started: string | null;
  finished: string | null;
  log: boolean;
};

/** One job of a run, with its steps in the order they run. */
export type RunJob = RunPart & { steps: RunPart[] };

/** The end of a step's log, or the lines around its errors; `cut` when there is more. */
export type RunLog = { log: string; cut: boolean };

/** Jobs that ended out of all of them. */
export const jobsDone = (jobs: readonly RunJob[]) => ({
  done: jobs.filter((j) => j.state !== "queued" && j.state !== "running").length,
  of: jobs.length,
});

/** Whether the run hasn't ended. */
export const isGoing = ({ state }: Pick<PipelineRun, "state">) => state === "queued" || state === "running";

/** The runs of several reads, each once, the last asked for first. */
export function mergeRuns(runs: readonly PipelineRun[]): PipelineRun[] {
  const each = new Map(runs.map((r) => [`${r.organization} ${r.project} ${r.id}`, r]));
  return [...each.values()].sort((a, b) => b.queued.localeCompare(a.queued) || b.id - a.id);
}
