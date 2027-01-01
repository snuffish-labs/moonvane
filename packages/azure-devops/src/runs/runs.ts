// Azure Pipelines' builds in every project the sign-in reaches, whoever asked for them (issue #2411), and a build's jobs
// and logs. Read by main while the window shows them. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import {
  aroundFailure,
  failedName,
  isGoing,
  jobsDone,
  lastOfEach,
  mergeRuns,
  runKey,
  worthAsking,
} from "@moonvane/pulls";
import type {
  PipelineDefinition,
  PipelineRun,
  RunJob,
  RunKey,
  RunLog,
  RunState,
  RunsRead,
  TriggerPipeline,
} from "@moonvane/pulls/protocol";
import { DevOpsRefused, get as fetchFrom, type Json, SignInRefused, send, Unreachable } from "../api/get.js";
import { listed, text } from "../pulls/pulls.js";

const API = "api-version=7.1";
/** The builds read of each project, of its pull requests, and of each branch its repositories start from. */
const LAST = 50;
/** The builds of one pipeline among those. */
const LAST_OF_EACH = 5;
/** Projects, and builds' jobs, read at the same time. */
const TOGETHER = 5;
/** The builds that passed whose waits are read at a time; the next reads bring the others'. */
const PASSED_AT_ONCE = 50;
/** A project where nothing was asked for in the last day is read this often, and the others at each read. */
const QUIET_EVERY = 5 * 60_000;
const DAY = 86_400_000;

const at = encodeURIComponent;
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const wordOf = (v: unknown) => (typeof v === "string" ? v : null);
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

/** A run's repository, null for one outside Azure Repos, when it ended, and what queues it again. */
export type Seen = {
  repositoryId: string | null;
  finished: string | null;
  pipelineId: number;
  sourceBranch: string;
  sourceVersion: string | null;
};
/** What an ended run's jobs say: the step it failed in, and how long it stood still. */
type Told = Pick<PipelineRun, "failedIn" | "waited">;
/** A project's runs as last read. */
type KnownProject = { at: number; runs: PipelineRun[] };
/**
 * What is kept between reads: each organization's projects; each project's runs, by address; what the jobs of each
 * ended run say, by when it ended; what is known of each run by its key, which says what may be opened; the last read
 * that worked; and until when Azure DevOps wants to be left alone, in milliseconds.
 */
export type KnownRuns = {
  projects: Map<string, { at: number; names: string[] }>;
  runs: Map<string, KnownProject>;
  ended: Map<string, Told>;
  seen: Map<string, Seen>;
  last: RunsRead | null;
  heldUntil: number;
};
export const noRunsKnown = (): KnownRuns => ({
  ...{ projects: new Map(), runs: new Map(), ended: new Map(), seen: new Map() },
  ...{ last: null, heldUntil: 0 },
});
const ending = (run: PipelineRun) => `${runKey(run)} ${run.finished}`;

/** How a build, a job or a step stands: a job's and a step's words for it are Azure DevOps's own for each. */
function stateOf({ status, state = status, result }: Json): RunState {
  if (state === "inProgress" || state === "cancelling") return "running";
  if (state !== "completed") return "queued";
  // One that went wrong in a part that may fail passed with issues.
  if (result === "succeeded" || result === "partiallySucceeded" || result === "succeededWithIssues") return "passed";
  if (result === "failed") return "failed";
  return result === "canceled" || result === "abandoned" ? "cancelled" : "skipped";
}

/** A project's repositories by their ids: the name of each, and the branch its others start from. */
type Repositories = Map<string, { name: string | null; main: string | null }>;

/** A branch or a tag as people write it. */
const refName = (ref: string) => ref.replace(/^refs\/(heads|tags)\//, "");

function runOf(b: Json, organization: string, project: string, repositories: Repositories): PipelineRun {
  const { id, name } = inside(b.repository);
  const repositoryId = text(id, "a build's repository");
  const its = repositories.get(repositoryId);
  const { id: pipelineId, name: called } = inside(b.definition);
  if (typeof b.id !== "number" || typeof pipelineId !== "number")
    throw new Error("Azure DevOps sent a build without a number");
  const state = stateOf(b);
  const ref = text(b.sourceBranch, "a build's branch");
  const pipeline = text(called, "a pipeline");
  const about = inside(b.triggerInfo);
  const pull = /^refs\/pull\/(\d+)\//.exec(ref)?.[1];
  const source = pull === undefined ? ref : wordOf(about["pr.sourceBranch"]);
  return {
    ...{ organization, project, repositoryId, repository: wordOf(name) ?? its?.name ?? repositoryId },
    ...{ id: b.id, pipelineId, pipeline },
    number: text(b.buildNumber, "a build's name"),
    title: wordOf(about["ci.message"]) || wordOf(about["pr.title"]) || pipeline,
    branch: source && refName(source),
    // Only the pull request tells one fork from another.
    fork: about["pr.isFork"] === "True" ? `!${pull}` : null,
    onDefault: its?.main === ref,
    pull: pull === undefined ? null : Number(pull),
    by: wordOf(inside(b.requestedFor).displayName) ?? "Azure Pipelines",
    scheduled: b.reason === "schedule",
    commit: wordOf(b.sourceVersion),
    state,
    ...{ jobs: null, failedIn: null, waited: 0 },
    queued: text(b.queueTime, "when a build was asked for"),
    started: wordOf(b.startTime),
    finished: wordOf(b.finishTime),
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
    ...{ started: wordOf(r.startTime), finished: wordOf(r.finishTime), log: isObject(r.log) },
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

/** From when to when, in milliseconds. */
type Span = { from: number; to: number };

/** How long at least one of `spans` lasted. */
function covered(spans: readonly Span[]): number {
  let [sum, until] = [0, Number.NEGATIVE_INFINITY];
  for (const { from, to } of spans.toSorted((a, b) => a.from - b.from)) {
    sum += Math.max(0, to - Math.max(from, until));
    until = Math.max(until, to);
  }
  return sum;
}

/**
 * How long an ended run stood still for approvals and checks, which Azure DevOps counts in the run's own time. While
 * another stage's job ran it didn't stand still. A stage's checkpoint lasts until all its checks have passed.
 */
function waitedIn(records: readonly Json[], { started, finished }: PipelineRun): number {
  if (started === null || finished === null) return 0;
  const [start, end] = [Date.parse(started), Date.parse(finished)];
  const spansOf = (type: string): Span[] =>
    records.flatMap((r) => {
      const [from, to] = [wordOf(r.startTime), wordOf(r.finishTime)];
      if (r.type !== type || from === null || to === null) return [];
      // The first stage's checks pass before the run starts.
      return [{ from: Math.max(start, Date.parse(from)), to: Math.min(end, Date.parse(to)) }];
    });
  const jobs = spansOf("Job");
  return covered([...jobs, ...spansOf("Checkpoint")]) - covered(jobs);
}

/** What `each` brings for every one of `all`, a few at a time. */
async function together<T, R>(all: readonly T[], each: (one: T) => Promise<R>): Promise<R[]> {
  const brought: R[] = [];
  for (let i = 0; i < all.length; i += TOGETHER)
    brought.push(...(await Promise.all(all.slice(i, i + TOGETHER).map(each))));
  return brought;
}

/** Takes what couldn't be read, and why. */
type Say = (missing: string) => void;
const isForbidden = (err: unknown) => err instanceof DevOpsRefused && err.status === 403;
/** That `what` couldn't be read. A wait is the same for all, so it is said once. */
const whyNot = (what: string, err: unknown) =>
  err instanceof AskedToWait ? err.message : `${what} couldn't be read: ${reason(err)}`;

async function projectRuns(organization: string, project: string, { auth, get, known, say }: Reading) {
  const url = `${orgUrl(organization)}/${at(project)}/_apis`;
  const builds = (more: string) =>
    listed(`${url}/build/builds?$top=${LAST}&queryOrder=queueTimeDescending${more}&${API}`, auth, get);
  const last = await builds("");
  if (last.length === 0) return [];
  const repositories: Repositories = new Map();
  for (const { id, name, defaultBranch } of await listed(`${url}/git/repositories?${API}`, auth, get))
    if (typeof id === "string") repositories.set(id, { name: wordOf(name), main: wordOf(defaultBranch) });
  // A busy project's last builds may not reach the ones on its main branch, nor a busy pipeline's the others' there.
  const branches = [...new Set([...repositories.values()].flatMap(({ main }) => main ?? []))];
  const onMain = await Promise.all(
    branches.map((branch) => builds(`&branchName=${at(branch)}&maxBuildsPerDefinition=${LAST_OF_EACH}`)),
  );
  // Nor do they reach the other pipelines when one runs every few minutes: a pull request's failed build would be left
  // out, and the window would say that everything passed.
  const beside =
    last.length < LAST
      ? []
      : await Promise.all([builds("&reasonFilter=pullRequest"), builds(`&maxBuildsPerDefinition=${LAST_OF_EACH}`)]);
  return mergeRuns(
    [...last, ...onMain.flat(), ...beside.flat()].flatMap((b) => {
      try {
        const run = runOf(b, organization, project, repositories);
        // Settings names a repository on GitHub by GitHub's id for it, which a build of it here doesn't say.
        const own = inside(b.repository).type === "TfsGit";
        known.seen.set(runKey(run), {
          repositoryId: own ? run.repositoryId : null,
          finished: run.finished,
          pipelineId: run.pipelineId,
          sourceBranch: text(b.sourceBranch, "a build's branch"),
          sourceVersion: run.commit,
        });
        return [run];
      } catch (err) {
        // One that MoonVane can't read doesn't hide the others.
        say(whyNot(`A build in ${project}`, err));
        return [];
      }
    }),
  );
}

/** The names of an organization's projects. */
async function projectsOf(organization: string, auth: string, get: typeof fetch): Promise<string[]> {
  const url = `${orgUrl(organization)}/_apis/projects?stateFilter=wellFormed&$top=1000&${API}`;
  return (await listed(url, auth, get)).map((p) => text(p.name, "a project"));
}

/** Whether a project is asked again: at each read while it is busy, and once in a while when it is quiet. */
const isDue = ({ at: read, runs }: KnownProject, now: number) =>
  now - read >= QUIET_EVERY || runs.some((r) => isGoing(r) || now - Date.parse(r.queued) < DAY);

/** What is read with, by whom, and what is kept of it. */
type Reading = { auth: string; get: typeof fetch; known: KnownRuns; now: number; say: Say };

/** An organization's projects, asked for once in a while, and the ones known when that fails. */
async function namesOf(organization: string, ask: () => Promise<string[]>, { known, now, say }: Reading) {
  const kept = known.projects.get(organization);
  if (kept && now - kept.at < QUIET_EVERY) return kept.names;
  try {
    const names = await ask();
    known.projects.set(organization, { at: now, names });
    return names;
  } catch (err) {
    if (!kept || err instanceof SignInRefused || err instanceof Unreachable) throw err;
    say(whyNot(`The projects in ${organization}`, err));
    return kept.names;
  }
}

/** The last builds in each project of one organization. Rejects when none could be had, now or before. */
async function organizationRuns(organization: string, reading: Reading): Promise<PipelineRun[]> {
  const { auth, get, known, now, say } = reading;
  let asked: Promise<string[]> | undefined;
  const askProjects = () => {
    asked ??= projectsOf(organization, auth, get);
    return asked;
  };
  const names = await namesOf(organization, askProjects, reading);
  const refused: string[] = [];
  const failed = async (project: string, err: unknown) => {
    if (err instanceof Unreachable) throw err;
    // Azure DevOps says the same of a sign-in that ran out and of one without the right to builds. The first can't read
    // the projects either, and then this rejects.
    if (err instanceof SignInRefused) await askProjects();
    if (err instanceof SignInRefused || isForbidden(err)) refused.push(project);
    else say(whyNot(`Builds in ${project}`, err));
  };
  const read = await together(names, async (project) => {
    const key = `${organization}/${project}`;
    const before = known.runs.get(key);
    if (before && !isDue(before, now)) return before.runs;
    try {
      const its = await projectRuns(organization, project, reading);
      known.runs.set(key, { at: now, runs: its });
      return its;
    } catch (err) {
      await failed(project, err);
      return before?.runs ?? [];
    }
  });
  if (refused.length > 0 && refused.length === names.length)
    say(`The sign-in can't read the builds in ${organization}. A token needs Build (Read).`);
  else if (refused.length > 0) say(`You may not see the builds in ${refused.join(", ")}.`);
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
  const missing = new Set<string>();
  const say: Say = (what) => missing.add(what);
  const runs: PipelineRun[] = [];
  let refusals = 0;
  for (const organization of organizations) {
    try {
      runs.push(...(await organizationRuns(organization, { auth, get, known, now, say })));
    } catch (err) {
      if (err instanceof SignInRefused) refusals += 1;
      // One organization can refuse a sign-in that the next takes. When all do, it has run out.
      if (err instanceof Unreachable || refusals === organizations.length) throw err;
      say(whyNot(`Builds in ${organization}`, err));
    }
  }
  const all = mergeRuns(runs);
  const endings = new Set(all.map(ending));
  for (const key of known.ended.keys()) if (!endings.has(key)) known.ended.delete(key);
  // Kept before the jobs are asked for, so the list shows when the network goes halfway.
  const last = all.map((run) => ({ ...run, ...known.ended.get(ending(run)) }));
  known.last = { at: new Date(now).toISOString(), runs: last, missing: [...missing] };
  const unknown = (run: PipelineRun) => !known.ended.has(ending(run));
  const passed = lastOfEach(last).filter((run) => run.state === "passed" && unknown(run));
  const worth = new Set([...worthAsking(last), ...passed.slice(0, PASSED_AT_ONCE)]);
  const told = await together(last, async (run) => {
    if (!worth.has(run) || !unknown(run)) return run;
    try {
      const records = await recordsOf(run, auth, get);
      const jobs = jobsOf(records);
      if (run.state === "running") return { ...run, jobs: jobsDone(jobs) };
      // A job may fail in a build that passes.
      const failedIn = run.state === "failed" ? failedName(jobs) : null;
      const its: Told = { failedIn, waited: waitedIn(records, run) };
      known.ended.set(ending(run), its);
      return { ...run, ...its };
    } catch (err) {
      if (err instanceof Unreachable) throw err;
      say(whyNot(`The jobs of ${run.pipeline} in ${run.project}`, err));
      return run;
    }
  });
  known.last = { at: new Date(now).toISOString(), runs: told, missing: [...missing] };
  return known.last;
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
  return { name: text(its.name, "a step"), ...aroundFailure(await log.text()) };
}

/** Retries failed jobs on `run` (`failedOnly`), or queues a new build of the same pipeline and commit (plan PA2). */
export async function rerunRun(
  run: RunKey,
  failedOnly: boolean,
  seen: Seen,
  auth: string,
  get: typeof fetch,
): Promise<void> {
  if (failedOnly) {
    await send(`${buildUrl(run)}?retry=true&${API}`, auth, get, { method: "PATCH", body: {} });
    return;
  }
  await send(`${orgUrl(run.organization)}/${at(run.project)}/_apis/build/builds?${API}`, auth, get, {
    method: "POST",
    body: {
      definition: { id: seen.pipelineId },
      sourceBranch: seen.sourceBranch,
      ...(seen.sourceVersion !== null && { sourceVersion: seen.sourceVersion }),
    },
  });
}

/** Cancels a queued or running Azure Pipelines build (plan PA2). */
export async function cancelRun(run: RunKey, auth: string, get: typeof fetch): Promise<void> {
  await send(`${buildUrl(run)}?${API}`, auth, get, { method: "PATCH", body: { status: "cancelling" } });
}

/** Pipelines in `organizations` that can be started by hand (plan PA2). */
export async function readDefinitions(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
  known: KnownRuns,
): Promise<PipelineDefinition[]> {
  const defs: PipelineDefinition[] = [];
  for (const organization of organizations) {
    let projects: string[];
    try {
      projects = known.projects.get(organization)?.names ?? (await projectsOf(organization, auth, get));
    } catch (err) {
      if (err instanceof Unreachable) throw err;
      continue;
    }
    const perProject = await together(projects, async (project): Promise<PipelineDefinition[]> => {
      try {
        const items = await listed(`${orgUrl(organization)}/${at(project)}/_apis/pipelines?${API}`, auth, get);
        const recent = known.runs.get(`${organization}/${project}`)?.runs ?? [];
        const defaultBranch = recent.find((r) => r.onDefault && r.branch)?.branch ?? "main";
        return items.flatMap((p) => {
          if (typeof p.id !== "number" || typeof p.name !== "string") return [];
          const repo = recent.find((r) => r.pipelineId === p.id)?.repository ?? project;
          return [
            {
              organization,
              project,
              repository: repo,
              pipelineId: p.id,
              name: p.name,
              defaultBranch,
              inputs: [],
            },
          ];
        });
      } catch (err) {
        if (err instanceof Unreachable) throw err;
        return [];
      }
    });
    defs.push(...perProject.flat());
  }
  return defs;
}

/** Starts a manual Azure Pipelines run on `branch` with optional template parameters (plan PA2). */
export async function triggerRun(req: TriggerPipeline, auth: string, get: typeof fetch): Promise<void> {
  const refName = req.branch.startsWith("refs/") ? req.branch : `refs/heads/${req.branch}`;
  const hasInputs = Object.keys(req.inputs).length > 0;
  await send(
    `${orgUrl(req.organization)}/${at(req.project)}/_apis/pipelines/${req.pipelineId}/runs?${API}`,
    auth,
    get,
    {
      method: "POST",
      body: {
        resources: { repositories: { self: { refName } } },
        ...(hasInputs && { templateParameters: req.inputs }),
      },
    },
  );
}
