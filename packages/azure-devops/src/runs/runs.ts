// Azure Pipelines' builds in every project the sign-in reaches, whoever asked for them (issue #2411), and a build's jobs
// and logs. Read by main while the window shows them. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { aroundFailure, isGoing, jobsDone, mergeRuns } from "@moonvane/pulls";
import type { PipelineRun, RunJob, RunKey, RunLog, RunState, RunsRead } from "@moonvane/pulls/protocol";
import { DevOpsRefused, get as fetchFrom, type Json, SignInRefused, send, Unreachable } from "../api/get.js";
import { listed, text } from "../pulls/pulls.js";

const API = "api-version=7.1";
/** The builds read of each project, and of each branch its repositories start from. */
const LAST = 50;
/** Projects, and builds' jobs, read at the same time. */
const TOGETHER = 5;
/** A project where nothing was asked for in the last day is read this often, and the others at each read. */
const QUIET_EVERY = 5 * 60_000;
const DAY = 86_400_000;
const HEADS = "refs/heads/";

const at = encodeURIComponent;
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const timeOf = (v: unknown) => (typeof v === "string" ? v : null);
const inside = (v: unknown): Json => (isObject(v) ? v : {});
const orgUrl = (organization: string) => `https://dev.azure.com/${at(organization)}`;
const buildUrl = ({ organization, project, id }: RunKey) =>
  `${orgUrl(organization)}/${at(project)}/_apis/build/builds/${id}`;

/** Azure DevOps wants to be left alone for a while. */
export class AskedToWait extends Error {
  constructor() {
    super("Azure DevOps asks MoonVane to wait before it reads more");
  }
}

/** A project's runs as last read. */
type KnownProject = { at: number; runs: PipelineRun[] };
/**
 * What is kept between reads: each organization's projects, each project's runs, by address, and until when Azure DevOps
 * wants to be left alone, in milliseconds.
 */
export type KnownRuns = {
  projects: Map<string, { at: number; names: string[] }>;
  runs: Map<string, KnownProject>;
  heldUntil: number;
};
export const noRunsKnown = (): KnownRuns => ({ projects: new Map(), runs: new Map(), heldUntil: 0 });

/** How a build, a job or a step stands: a job's and a step's words for it are Azure DevOps's own for each. */
function stateOf({ status, state = status, result }: Json): RunState {
  if (state === "inProgress" || state === "cancelling") return "running";
  if (state !== "completed") return "queued";
  // One that went wrong in a part that may fail passed with issues.
  if (result === "succeeded" || result === "partiallySucceeded" || result === "succeededWithIssues") return "passed";
  if (result === "failed") return "failed";
  return result === "canceled" || result === "abandoned" ? "cancelled" : "skipped";
}

/** The branch each repository's others start from, by the repository's id. */
type Defaults = Map<string, string>;

function runOf(b: Json, organization: string, project: string, defaults: Defaults): PipelineRun {
  const { id, name } = inside(b.repository);
  const repositoryId = text(id, "a build's repository");
  const { id: pipelineId, name: pipeline } = inside(b.definition);
  if (typeof b.id !== "number" || typeof pipelineId !== "number")
    throw new Error("Azure DevOps sent a build without a number");
  const state = stateOf(b);
  const ref = text(b.sourceBranch, "a build's branch");
  const number = text(b.buildNumber, "a build's name");
  const about = inside(b.triggerInfo);
  const pull = /^refs\/pull\/(\d+)\//.exec(ref)?.[1];
  const source = pull === undefined ? ref : timeOf(about["pr.sourceBranch"]);
  return {
    ...{ organization, project, repositoryId, repository: timeOf(name) ?? repositoryId },
    ...{ id: b.id, pipelineId, number },
    pipeline: text(pipeline, "a pipeline"),
    title: timeOf(about["ci.message"]) || timeOf(about["pr.title"]) || number,
    branch: source && source.replace(HEADS, ""),
    onDefault: defaults.get(repositoryId) === ref,
    pull: pull === undefined ? null : Number(pull),
    by: timeOf(inside(b.requestedFor).displayName) ?? "Azure Pipelines",
    scheduled: b.reason === "schedule",
    commit: text(b.sourceVersion, "a build's commit"),
    state,
    jobs: null,
    queued: text(b.queueTime, "when a build was asked for"),
    started: timeOf(b.startTime),
    finished: timeOf(b.finishTime),
    url: `${orgUrl(organization)}/${at(project)}/_build/results?buildId=${b.id}`,
  };
}

/** What a build has done so far; nothing before it starts. */
async function recordsOf(run: RunKey, auth: string, get: typeof fetch): Promise<Json[]> {
  const res = await fetchFrom(`${buildUrl(run)}/timeline?${API}`, auth, get);
  // A build that never ran a step has no timeline.
  if (res.status === 204) return [];
  const timeline: unknown = await res.json();
  const { records } = inside(timeline);
  return Array.isArray(records) ? records.filter(isObject) : [];
}

/** The jobs with their steps. A job is in a phase, and that in a stage where the pipeline has them. */
function jobsOf(records: readonly Json[]): RunJob[] {
  const above = (r: Json | undefined) => records.find((p) => p.id === r?.parentId);
  const orderOf = (r: Json | undefined) => Number(r?.order ?? 0);
  const ofType = (type: string) => records.filter((r) => r.type === type).sort((a, b) => orderOf(a) - orderOf(b));
  const partOf = (r: Json, what: string) => ({
    ...{ id: text(r.id, what), name: text(r.name, what), state: stateOf(r) },
    ...{ started: timeOf(r.startTime), finished: timeOf(r.finishTime), log: isObject(r.log) },
  });
  const stages = ofType("Stage");
  const tasks = ofType("Task");
  return ofType("Job")
    .map((job) => ({ job, phase: above(job), stage: above(above(job)) }))
    .sort((a, b) => orderOf(a.stage) - orderOf(b.stage) || orderOf(a.phase) - orderOf(b.phase))
    .map(({ job, stage }) => {
      const part = partOf(job, "a job");
      const steps = tasks.filter((t) => t.parentId === job.id).map((t) => partOf(t, "a step"));
      // The only stage of a pipeline says nothing: Azure DevOps makes one up where there is none.
      const name = stage && stages.length > 1 ? `${text(stage.name, "a stage")} › ${part.name}` : part.name;
      return { ...part, name, steps };
    });
}

/** What `each` brings for every one of `all`, a few at a time. */
async function together<T, R>(all: readonly T[], each: (one: T) => Promise<R>): Promise<R[]> {
  const brought: R[] = [];
  for (let i = 0; i < all.length; i += TOGETHER)
    brought.push(...(await Promise.all(all.slice(i, i + TOGETHER).map(each))));
  return brought;
}

/** Every other read would fail the same way. */
const isEveryones = (err: unknown) =>
  err instanceof SignInRefused || err instanceof Unreachable || err instanceof AskedToWait;
const isRefusal = (err: unknown) => err instanceof DevOpsRefused && (err.status === 401 || err.status === 403);

async function projectRuns(organization: string, project: string, auth: string, get: typeof fetch) {
  const url = `${orgUrl(organization)}/${at(project)}/_apis`;
  const builds = (more: string) =>
    listed(`${url}/build/builds?$top=${LAST}&queryOrder=queueTimeDescending${more}&${API}`, auth, get);
  const last = await builds("");
  if (last.length === 0) return [];
  const defaults: Defaults = new Map();
  for (const { id, defaultBranch } of await listed(`${url}/git/repositories?${API}`, auth, get))
    if (typeof id === "string" && typeof defaultBranch === "string") defaults.set(id, defaultBranch);
  // A busy project's last builds may not reach the ones on its main branch.
  const branches = [...new Set(defaults.values())];
  const onMain = await Promise.all(branches.map((branch) => builds(`&branchName=${at(branch)}`)));
  return mergeRuns([...last, ...onMain.flat()].map((b) => runOf(b, organization, project, defaults)));
}

/** The names of an organization's projects, asked for again once in a while. */
async function projectsOf(organization: string, auth: string, get: typeof fetch, known: KnownRuns, now: number) {
  const kept = known.projects.get(organization);
  if (kept && now - kept.at < QUIET_EVERY) return kept.names;
  const url = `${orgUrl(organization)}/_apis/projects?stateFilter=wellFormed&$top=1000&${API}`;
  const names = (await listed(url, auth, get)).map((p) => text(p.name, "a project"));
  known.projects.set(organization, { at: now, names });
  return names;
}

/** Whether a project is asked again: at each read while it is busy, and once in a while when it is quiet. */
const isDue = ({ at: read, runs }: KnownProject, now: number) =>
  now - read >= QUIET_EVERY || runs.some((r) => isGoing(r) || now - Date.parse(r.queued) < DAY);

/** The last builds in each project of one organization. What can't be read is added to `missing`. */
async function organizationRuns(
  organization: string,
  auth: string,
  get: typeof fetch,
  known: KnownRuns,
  now: number,
  missing: string[],
): Promise<PipelineRun[]> {
  const projects = await projectsOf(organization, auth, get, known, now);
  const refused: string[] = [];
  const read = await together(projects, async (project) => {
    const key = `${organization}/${project}`;
    const kept = known.runs.get(key);
    if (kept && !isDue(kept, now)) return kept.runs;
    try {
      const its = await projectRuns(organization, project, auth, get);
      known.runs.set(key, { at: now, runs: its });
      return its;
    } catch (err) {
      if (isEveryones(err)) throw err;
      if (isRefusal(err)) refused.push(project);
      else missing.push(`Builds in ${project} couldn't be read: ${reason(err)}`);
      return kept?.runs ?? [];
    }
  });
  if (refused.length > 0 && refused.length === projects.length)
    missing.push(`The sign-in can't read the builds in ${organization}. A token needs Build (Read).`);
  else if (refused.length > 0) missing.push(`You may not see the builds in ${refused.join(", ")}.`);
  return read.flat();
}

/**
 * The last builds in each project of `organizations`. What can't be read is named, and the rest still come. `known`
 * keeps what was read between reads: most projects of a large organization are quiet, and are asked seldom.
 */
export async function readRuns(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
  known: KnownRuns,
  now = Date.now(),
): Promise<RunsRead> {
  const missing: string[] = [];
  const runs: PipelineRun[] = [];
  let refusals = 0;
  for (const organization of organizations) {
    try {
      runs.push(...(await organizationRuns(organization, auth, get, known, now, missing)));
    } catch (err) {
      // One organization can refuse a sign-in that the next takes. When all do, it has run out.
      if (err instanceof SignInRefused) refusals += 1;
      if (isEveryones(err) && (!(err instanceof SignInRefused) || refusals === organizations.length)) throw err;
      missing.push(`Builds in ${organization} couldn't be read: ${reason(err)}`);
    }
  }
  const counted = await together(mergeRuns(runs), async (run) => {
    if (run.state !== "running") return run;
    try {
      return { ...run, jobs: jobsDone(jobsOf(await recordsOf(run, auth, get))) };
    } catch (err) {
      if (isEveryones(err)) throw err;
      missing.push(`The jobs of ${run.pipeline} in ${run.project} couldn't be read: ${reason(err)}`);
      return run;
    }
  });
  return { runs: counted, missing };
}

/** The build's jobs by stage, in the order they run. */
export const readJobs = async (run: RunKey, auth: string, get: typeof fetch): Promise<RunJob[]> =>
  jobsOf(await recordsOf(run, auth, get));

/** The log of a job or a step of it, by its id. */
export async function readLog(run: RunKey, part: string, auth: string, get: typeof fetch): Promise<RunLog> {
  const its = (await recordsOf(run, auth, get)).find((r) => r.id === part);
  if (!its) throw new Error("Azure DevOps doesn't have that step any more");
  if (!isObject(its.log)) throw new Error("It has no log yet");
  const log = await send(`${buildUrl(run)}/logs/${Number(its.log.id)}?${API}`, auth, get, { accept: "text/plain" });
  return aroundFailure(await log.text());
}
