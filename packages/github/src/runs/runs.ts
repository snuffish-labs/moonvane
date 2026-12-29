// GitHub Actions' runs in the repositories you track, whoever started them (issue #2411), and a run's jobs and logs. Read
// by main while the window shows them. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { aroundFailure, isGoing, jobsDone, mergeRuns } from "@moonvane/pulls";
import type { PipelineRun, RunJob, RunKey, RunLog, RunState, RunsRead } from "@moonvane/pulls/protocol";
import { type Json, Offline, RateLimited, SignInRefused } from "../api/ask.js";
import { commit, count, inside, text } from "../api/parts.js";
import { answerTo, type KnownAnswers, read, readAgain } from "../api/rest.js";
import { FAILED, linesBetween } from "../waits/builds.js";

/** The runs read of each repository, and of its default branch, which a busy repository's last runs may not reach. */
const LAST = 50;
/** Repositories, and runs' jobs, read at the same time. */
const TOGETHER = 5;

const at = encodeURIComponent;
const wordOf = (v: unknown) => (typeof v === "string" ? v : null);

/** How a run, a job or a step stands. */
function stateOf({ status, conclusion }: Json): RunState {
  if (status === "in_progress") return "running";
  if (status !== "completed") return "queued";
  if (conclusion === "success") return "passed";
  if (FAILED.includes(String(conclusion))) return "failed";
  // The rest are skipped, neutral, stale, and a fork's that waits for someone to allow it.
  return conclusion === "cancelled" ? "cancelled" : "skipped";
}

function runOf(r: Json, repositoryId: string, name: string, main: string): PipelineRun {
  const own = name.slice(name.indexOf("/") + 1);
  const state = stateOf(r);
  const [pull] = Array.isArray(r.pull_requests) ? r.pull_requests : [];
  const number = String(count(r.run_number, "a run's number"));
  const title = wordOf(r.display_title);
  const branch = wordOf(r.head_branch);
  return {
    ...{ organization: name, project: own, repositoryId, repository: own },
    id: count(r.id, "a run"),
    pipelineId: count(r.workflow_id, "a workflow"),
    // A workflow without a name goes by its file.
    pipeline: wordOf(r.name) ?? text(r.path, "a workflow"),
    number,
    title: title || `#${number}`,
    branch,
    // A fork's branch can have the same name.
    onDefault: branch === main && String(inside(r.head_repository).id) === repositoryId,
    pull: isObject(pull) ? count(pull.number, "a pull request") : null,
    by: isObject(r.actor) ? text(r.actor.login, "a login") : "ghost",
    scheduled: r.event === "schedule",
    commit: commit(r.head_sha),
    state,
    jobs: null,
    queued: text(r.created_at, "when a run was asked for"),
    started: state === "queued" ? null : wordOf(r.run_started_at),
    finished: isGoing({ state }) ? null : wordOf(r.updated_at),
    url: text(r.html_url, "a run's address"),
  };
}

const runsPath = (name: string) => `/repos/${name}/actions/runs`;
const jobsPath = ({ organization, id }: RunKey) => `${runsPath(organization)}/${id}/jobs?filter=latest&per_page=100`;
/** Asks a path again, as `readAgain` does. */
type Again = (path: string) => Promise<unknown>;

function listOf(body: unknown, key: string): Json[] {
  const list = inside(body)[key];
  if (!Array.isArray(list)) throw new Error(`GitHub sent no ${key.replace("_", " ")}`);
  return list.filter(isObject);
}

function jobOf(j: Json): RunJob {
  const partOf = (p: Json, id: string, what: string) => {
    const state = stateOf(p);
    return {
      ...{ id, name: text(p.name, what), state },
      started: state === "queued" ? null : wordOf(p.started_at),
      finished: wordOf(p.completed_at),
    };
  };
  const job = partOf(j, String(count(j.id, "a job")), "a job");
  const steps = Array.isArray(j.steps) ? j.steps.filter(isObject) : [];
  // GitHub has a job's log once the job ends, and none before that, also for the steps that have ended. One cancelled
  // before it got a machine has no steps, and never a log.
  const hasLog = j.status === "completed" && steps.length > 0;
  return {
    ...job,
    log: hasLog,
    steps: steps.map((s) => {
      const step = partOf(s, String(count(s.number, "a step")), "a step");
      return { ...step, log: hasLog && step.state !== "skipped" };
    }),
  };
}

/** All jobs of a run, of its last try: a matrix can have more than GitHub gives at a time. */
async function jobsOf(run: RunKey, again: Again): Promise<RunJob[]> {
  const jobs: Json[] = [];
  for (let page = 1; ; page++) {
    const body = await again(`${jobsPath(run)}&page=${page}`);
    const more = listOf(body, "jobs");
    jobs.push(...more);
    if (more.length === 0 || jobs.length >= count(inside(body).total_count, "how many jobs")) return jobs.map(jobOf);
  }
}

/** What `each` brings for every one of `all`, a few at a time. */
async function together<T, R>(all: readonly T[], each: (one: T) => Promise<R>): Promise<R[]> {
  const brought: R[] = [];
  for (let i = 0; i < all.length; i += TOGETHER)
    brought.push(...(await Promise.all(all.slice(i, i + TOGETHER).map(each))));
  return brought;
}

/**
 * The last runs in each of the repositories `tracked`, names by id. One that can't be read is named, and the rest still
 * come. `known` keeps GitHub's answers between reads.
 */
export async function readRuns(
  tracked: Record<string, string>,
  token: string,
  get: typeof fetch,
  known: KnownAnswers,
): Promise<RunsRead> {
  const again: Again = (path) => readAgain(path, token, get, known);
  const missing: string[] = [];
  /** What `reading` brings, or nothing and why. */
  const orSay = async <T>(what: string, reading: () => Promise<T>): Promise<T | null> => {
    try {
      return await reading();
    } catch (err) {
      // Every other one would fail the same way.
      if (err instanceof RateLimited || err instanceof Offline || err instanceof SignInRefused) throw err;
      missing.push(`${what} couldn't be read: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };
  const read = await together(Object.entries(tracked), ([id, name]) =>
    orSay(`Runs in ${name}`, async () => {
      const main = text(inside(await again(`/repos/${name}`)).default_branch, "a default branch");
      const pages = await Promise.all([
        again(`${runsPath(name)}?per_page=${LAST}`),
        again(`${runsPath(name)}?branch=${at(main)}&per_page=${LAST}`),
      ]);
      const listed = pages.flatMap((page) => listOf(page, "workflow_runs"));
      // One that MoonVane can't read doesn't hide the others.
      const read = await Promise.all(
        listed.map((r) => orSay(`A run in ${name}`, async () => runOf(r, id, name, main))),
      );
      return read.filter((r) => r !== null);
    }),
  );
  const runs = mergeRuns(read.flatMap((r) => r ?? []));
  // Else the jobs of every run that ever ran while the app was open would stay in memory.
  const listed = new Set(runs.map(jobsPath));
  for (const path of known.keys())
    if (path.includes("/jobs?") && !listed.has(path.replace(/&page=\d+$/, ""))) known.delete(path);
  const counted = await together(runs, async (run) => {
    if (run.state !== "running") return run;
    const jobs = await orSay(`The jobs of ${run.pipeline} in ${run.organization}`, () => jobsOf(run, again));
    return { ...run, jobs: jobs && jobsDone(jobs) };
  });
  return { runs: counted, missing };
}

/** The run's jobs, of its last try, in the order they started. */
export const readJobs = (run: RunKey, token: string, get: typeof fetch, known: KnownAnswers): Promise<RunJob[]> =>
  jobsOf(run, (path) => readAgain(path, token, get, known));

/** When a step's lines end, in milliseconds. GitHub gives whole seconds, so its last one can be the next step's too. */
function endOf(step: Json, steps: readonly Json[]): number {
  const from = Date.parse(String(step.started_at));
  const end = Date.parse(String(step.completed_at)) + 1000;
  const next = steps.find((s) => Number(s.number) > Number(step.number) && s.conclusion !== "skipped");
  // A failed step's error is its last line, and in any other's log the next step's error would mislead.
  if (!next || FAILED.includes(String(step.conclusion))) return end;
  return Math.max(from + 1000, Math.min(end, Date.parse(String(next.started_at))));
}

/** A step's log, or its job's when `step` is null. Empty for a step that wrote nothing. */
export async function readLog(
  { organization }: RunKey,
  job: string,
  step: string | null,
  token: string,
  get: typeof fetch,
): Promise<RunLog> {
  const path = `/repos/${organization}/actions/jobs/${at(job)}`;
  const [log, { body }] = await Promise.all([
    answerTo(`${path}/logs`, token, get).then((res) => res.text()),
    read(path, token, get),
  ]);
  if (step === null) return aroundFailure(log);
  const steps = listOf(body, "steps");
  const its = steps.find((s) => String(s.number) === step);
  if (!its) throw new Error("GitHub doesn't have that step any more");
  return aroundFailure(linesBetween(log, Date.parse(String(its.started_at)), endOf(its, steps)));
}
