// The failed GitHub Actions runs on your own branches (plan GH10), each with the step that failed and its log around the
// failure, and the failed checks other services ran on your open pull requests, which only have a link. Read in the
// sync process, last.

import { isObject } from "@moonvane/core/json-file";
import { aroundFailure } from "@moonvane/pulls";
import type { FailedBuild, FailedStep } from "@moonvane/pulls/protocol";
import { ask, type Json, RateLimited } from "../api/ask.js";
import { commit, count, inside, loginOf, nodes, text } from "../api/parts.js";
import { answerTo, read } from "../api/rest.js";

/** What a read left out: a repository's runs, or those of one workflow on one branch of it. */
type Unread = { repositoryId: string; run: Pick<FailedBuild, "pipeline" | "branch"> | null };
/** What a read brought. `missing`: why something was left out. */
export type BuildsRead = { builds: FailedBuild[]; missing: string[]; unread: Unread[] };

/** How far back a run may have failed: a branch left for longer waits for nobody. */
const DAYS = 14;
/** Your runs per repository, the ones started last first, and pull requests per page. */
const RUNS = 100;
const PULLS = 50;
/** The runs looked at to find a branch's latest one that says something. */
const LATEST = 10;
/** Repositories read at the same time. */
const TOGETHER = 5;

export const FAILED = ["failure", "timed_out", "startup_failure"];
const at = encodeURIComponent;
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Your open pull requests with the checks on their last commit. */
const MINE = `query ($after: String) {
  search(type: ISSUE, query: "is:pr is:open archived:false author:@me", first: ${PULLS}, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest {
      number url headRefName headRepository { databaseId }
      repository { databaseId nameWithOwner }
      closingIssuesReferences(first: 20) { nodes { number repository { nameWithOwner } } }
      commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: 100) { nodes {
        __typename
        ... on CheckRun { databaseId name conclusion completedAt detailsUrl checkSuite { workflowRun { id } } }
        ... on StatusContext { context state createdAt targetUrl }
      } } } } } }
    } }
  }
}`;

const BRANCH = `query ($owner: String!, $name: String!, $ref: String!) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef { name }
    ref(qualifiedName: $ref) { associatedPullRequests(states: OPEN, first: 20) { nodes { author { login } } } }
  }
}`;

/** The failed step of each run by its address and when it finished: its failed jobs can run again under the same number. */
export type KnownSteps = Map<string, FailedStep | null>;
const stepKey = (b: Pick<FailedBuild, "url" | "finished">) => `${b.url} ${b.finished}`;

type Repository = { id: string; name: string; token: string; get: typeof fetch; me: string };
/** `from`: the repository its branch is in, which for a fork is another; null once that is gone. */
type YourPull = {
  repositoryId: string;
  from: string | null;
  branch: string;
  pull: number;
  items: number[];
  json: Json;
};

/** Every open pull request of yours in the repositories with the ids `tracked`. */
async function yourPulls(tracked: readonly string[], token: string, get: typeof fetch, missing: Set<string>) {
  const pulls: YourPull[] = [];
  let after: string | null = null;
  for (;;) {
    const answer = await ask(MINE, { after }, token, get);
    for (const why of answer.missing) missing.add(why);
    const page = inside(answer.data.search);
    for (const json of nodes(page)) {
      const { databaseId, nameWithOwner } = inside(json.repository);
      const repositoryId = String(databaseId);
      if (!tracked.includes(repositoryId)) continue;
      const closes = nodes(json.closingIssuesReferences).filter(
        (i) => inside(i.repository).nameWithOwner === nameWithOwner,
      );
      const { databaseId: from } = inside(json.headRepository);
      pulls.push({
        repositoryId,
        from: from === undefined ? null : String(from),
        branch: text(json.headRefName, "a branch"),
        pull: count(json.number, "a pull request"),
        items: closes.map((i) => count(i.number, "an issue")),
        json,
      });
    }
    const { hasNextPage, endCursor } = inside(page.pageInfo);
    if (hasNextPage !== true) return pulls;
    after = text(endCursor, "a page");
  }
}

/** Which build it is among all: `organization` is the repository by its full name, as an issue's is. */
const placed = (id: string, name: string) => {
  const own = name.slice(name.indexOf("/") + 1);
  return { organization: name, project: own, repositoryId: id, repository: own };
};

/** Where a check another service ran says more; the pull request's own checks when it gives no address. */
const pageOf = (address: unknown, pull: Json) =>
  typeof address === "string" && /^https?:\/\//.test(address)
    ? address
    : `${text(pull.url, "a pull request's address")}/checks`;

/** The failed checks on a pull request that no GitHub Actions run made. */
function fromElsewhere({ repositoryId, branch, pull, items, json }: YourPull): FailedBuild[] {
  const last = inside(nodes(json.commits)[0]?.commit);
  const failed = nodes(inside(last.statusCheckRollup).contexts).flatMap((check) => {
    if (check.__typename === "StatusContext") {
      const { context, state, createdAt, targetUrl } = check;
      return state === "FAILURE" || state === "ERROR" ? [{ id: 0, name: context, at: createdAt, page: targetUrl }] : [];
    }
    const isActions = isObject(inside(check.checkSuite).workflowRun);
    if (isActions || !FAILED.includes(String(check.conclusion).toLowerCase())) return [];
    return [{ id: Number(check.databaseId), name: check.name, at: check.completedAt, page: check.detailsUrl }];
  });
  return failed.map((check) => ({
    ...placed(repositoryId, text(inside(json.repository).nameWithOwner, "a repository")),
    id: check.id,
    pipeline: text(check.name, "a check"),
    ...{ branch, pull, items },
    commit: commit(last.oid),
    finished: text(check.at, "when a check finished"),
    url: pageOf(check.page, json),
    step: null,
    elsewhere: true,
  }));
}

/** Which workflow on which branch: a later run of the same replaces what an earlier one said. */
const lineOf = (r: Json) => `${r.workflow_id} ${r.head_branch} ${inside(r.head_repository).id}`;
/** One that was cancelled or skipped says nothing of the commit. */
const says = (r: Json) => r.conclusion === "success" || FAILED.includes(String(r.conclusion));

/** The latest run of each workflow and branch that says something, by number. */
function latest(runs: readonly Json[]): Json[] {
  const found = new Map<string, Json>();
  for (const r of runs.toSorted((a, b) => Number(b.id) - Number(a.id)))
    if (says(r) && !found.has(lineOf(r))) found.set(lineOf(r), r);
  return [...found.values()];
}

async function runsAt(path: string, { token, get }: Repository): Promise<Json[]> {
  const { body } = await read(path, token, get);
  const { workflow_runs: runs } = inside(body);
  if (!Array.isArray(runs)) throw new Error("GitHub sent no runs");
  return runs.filter(isObject);
}

/** Whether a branch you ran something on, without a pull request of yours, is your own. */
async function isYours(run: Json, { id, name: full, token, get, me }: Repository): Promise<boolean> {
  // A fork's branch counts only through its pull request.
  if (String(inside(run.head_repository).id) !== id) return false;
  const branch = text(run.head_branch, "a run's branch");
  const [owner, name] = full.split("/");
  const { data, missing } = await ask(BRANCH, { owner, name, ref: `refs/heads/${branch}` }, token, get);
  if (!isObject(data.repository)) throw new Error(missing.join(" ") || "GitHub didn't say whose the branch is");
  const { ref, defaultBranchRef } = data.repository;
  // One that is gone was merged or given up, and the default branch is everyone's.
  if (!isObject(ref) || inside(defaultBranchRef).name === branch) return false;
  return nodes(ref.associatedPullRequests).every(({ author }) => loginOf(author) === me);
}

/** A job's log written from `from` until `to`, in milliseconds: each line starts with when it was written. */
export const linesBetween = (log: string, from: number, to: number): string =>
  log
    .split("\n")
    .filter((line) => {
      const written = Date.parse(line.replace(/^\uFEFF/, "").slice(0, 19) + "Z");
      return written >= from && written < to;
    })
    .join("\n");

/** The failed step's part of its job's log. */
function linesOf(log: string, step: Json): string {
  // GitHub gives whole seconds, and the step's error is its last line.
  const to = Date.parse(String(step.completed_at)) + 1000;
  // Without the times the whole log is better than none of it.
  return linesBetween(log, Date.parse(String(step.started_at)), to) || log;
}

/** The step that failed first, with its log; null when no job ran, as for a workflow file GitHub can't read. */
async function failedStep(run: number, { name, token, get }: Repository): Promise<FailedStep | null> {
  const { body } = await read(`/repos/${name}/actions/runs/${run}/jobs?filter=latest&per_page=100`, token, get);
  const jobs = inside(body).jobs;
  const [job] = (Array.isArray(jobs) ? jobs.filter(isObject) : [])
    .filter((j) => FAILED.includes(String(j.conclusion)))
    .sort((a, b) => String(a.completed_at).localeCompare(String(b.completed_at)));
  if (!job) return null;
  const id = count(job.id, "a job");
  const steps = Array.isArray(job.steps) ? job.steps.filter(isObject) : [];
  const step = steps.find((s) => FAILED.includes(String(s.conclusion)));
  const log = await (await answerTo(`/repos/${name}/actions/jobs/${id}/logs`, token, get)).text();
  return {
    // A job whose runner was lost has no step that failed.
    name: text(step ? step.name : job.name, "a run's step"),
    ...aroundFailure(step ? linesOf(log, step) : log),
    page: `/job/${id}${step ? `#step:${count(step.number, "a step")}:1` : ""}`,
  };
}

async function stepOf(build: FailedBuild, repository: Repository, known: KnownSteps): Promise<FailedBuild["step"]> {
  const kept = known.get(stepKey(build));
  if (kept !== undefined) return kept;
  try {
    const step = await failedStep(build.id, repository);
    known.set(stepKey(build), step);
    return step;
  } catch (err) {
    if (err instanceof RateLimited) throw err;
    return { error: reason(err) };
  }
}

/** The latest run of the same workflow and branch as `run`, when it failed on a branch of yours; else null. */
async function failedNow(run: Json, repository: Repository, pulls: readonly YourPull[], known: KnownSteps) {
  const branch = text(run.head_branch, "a run's branch");
  // A fork's branch can have the name of one here.
  const from = String(inside(run.head_repository).id);
  const asked = pulls.find((p) => p.repositoryId === repository.id && p.branch === branch && p.from === from);
  if (!asked && !(await isYours(run, repository))) return null;
  // Someone else may have run it again since.
  const same = `/repos/${repository.name}/actions/workflows/${count(run.workflow_id, "a workflow")}/runs`;
  const runs = await runsAt(`${same}?branch=${at(branch)}&status=completed&per_page=${LATEST}`, repository);
  const last = latest(runs).find((r) => lineOf(r) === lineOf(run)) ?? run;
  if (last.conclusion === "success") return null;
  const build: FailedBuild = {
    ...placed(repository.id, repository.name),
    id: count(last.id, "a run"),
    pipeline: text(last.name, "a workflow"),
    branch,
    pull: asked?.pull ?? null,
    items: asked?.items ?? [],
    commit: commit(last.head_sha),
    finished: text(last.updated_at, "when a run finished"),
    url: text(last.html_url, "a run's address"),
    step: null,
  };
  return { ...build, step: await stepOf(build, repository, known) };
}

/** The failed runs on your branches in one repository. */
async function repositoryBuilds(
  repository: Repository,
  pulls: readonly YourPull[],
  known: KnownSteps,
  since: Date,
  missing: Set<string>,
  unread: Unread[],
): Promise<FailedBuild[]> {
  const builds: FailedBuild[] = [];
  const failed = (err: unknown, run: Unread["run"]) => {
    // Every other one would fail the same way.
    if (err instanceof RateLimited) throw err;
    missing.add(`Runs in ${repository.name} couldn't be read: ${reason(err)}`);
    unread.push({ repositoryId: repository.id, run });
  };
  try {
    const query = `actor=${at(repository.me)}&created=${at(`>=${since.toISOString().slice(0, 19)}Z`)}&per_page=${RUNS}`;
    const yours = latest(await runsAt(`/repos/${repository.name}/actions/runs?${query}`, repository));
    for (const run of yours.filter((r) => r.conclusion !== "success")) {
      const build = await failedNow(run, repository, pulls, known).catch((err: unknown) =>
        failed(err, { pipeline: String(run.name), branch: String(run.head_branch) }),
      );
      if (build) builds.push(build);
    }
  } catch (err) {
    failed(err, null);
  }
  return builds;
}

/**
 * The failed runs and checks on your own branches in the repositories with the ids `ids`, whose names `tracked` has, the
 * last to fail first. `known` keeps the logs between reads.
 */
export async function readBuilds(
  ids: readonly string[],
  tracked: Record<string, string>,
  me: string,
  token: string,
  get: typeof fetch,
  known: KnownSteps,
  now = new Date(),
): Promise<BuildsRead> {
  if (ids.length === 0) return { builds: [], missing: [], unread: [] };
  const missing = new Set<string>();
  const unread: Unread[] = [];
  const since = new Date(now.getTime() - DAYS * 86_400_000);
  const pulls = await yourPulls(ids, token, get, missing);
  const builds = pulls.flatMap(fromElsewhere).filter((b) => Date.parse(b.finished) >= since.getTime());
  const repositories = ids.flatMap((id) => {
    const name = tracked[id];
    return name === undefined ? [] : [{ id, name, token, get, me }];
  });
  for (let i = 0; i < repositories.length; i += TOGETHER) {
    const some = repositories.slice(i, i + TOGETHER);
    builds.push(
      ...(await Promise.all(some.map((r) => repositoryBuilds(r, pulls, known, since, missing, unread)))).flat(),
    );
  }
  // Those of a repository that couldn't be read are read again: it is seldom, and nothing is lost.
  const shown = new Set(builds.map(stepKey));
  for (const key of known.keys()) if (!shown.has(key)) known.delete(key);
  builds.sort((a, b) => b.finished.localeCompare(a.finished));
  return { builds, missing: [...missing], unread };
}
