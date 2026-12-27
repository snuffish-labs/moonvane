// The failed builds on your own branches (plan DO17), each with the step that failed and its log around the failure.
// Read in the sync process. No Electron import, so tests pass `fetch` in.

import { stripVTControlCharacters } from "node:util";
import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, get as fetchFrom, getJson, type Json, SignInRefused, send, Unreachable } from "./get.js";
import { yourId } from "./item.js";
import type { FailedBuild, FailedStep, SyncFailure } from "./protocol.js";
import { listed, text } from "./pulls.js";

const API = "api-version=7.1";
/** How far back a build may have failed: a branch left for longer waits for nobody. */
const DAYS = 14;
/** Your builds per project, the ones that finished last first. */
const MOST = 200;
/** The builds looked at to find a branch's latest one that wasn't cancelled. */
const LATEST = 10;
/** What Claude and you get of a log: lines before the first error, lines after the last one, and at most so much. */
const BEFORE = 40;
const AFTER = 5;
const MOST_LINES = 200;
const MOST_CHARS = 20_000;

const HEADS = "refs/heads/";
const at = encodeURIComponent;
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const idOf = (value: unknown): unknown => (isObject(value) ? value.id : undefined);

/** The log around its errors, without colours and the time each line starts with; `cut` when that isn't all of it. */
export function aroundFailure(log: string): { log: string; cut: boolean } {
  const lines = stripVTControlCharacters(log)
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/)
    .map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ""));
  const isError = (l: string) => l.startsWith("##[error]");
  const marked = lines.findIndex(isError);
  // Without a marked error the end says most.
  const first = marked === -1 ? lines.length : marked;
  const to = Math.min(lines.findLastIndex(isError) + 1 + AFTER, first + MOST_LINES - BEFORE);
  const lead = lines.slice(Math.max(0, first - BEFORE), first).join("\n");
  const rest = lines.slice(first, to).join("\n");
  // Long lines before the errors must not push them out.
  const kept = [lead.slice(-MOST_CHARS / 2), rest.slice(0, MOST_CHARS / 2)].filter((part) => part !== "").join("\n");
  return { log: kept, cut: kept.length < lines.join("\n").length };
}

/** One project of an organization, and who asks. */
type Project = { url: string; auth: string; get: typeof fetch; you: string };

/** The step that failed first, with its log; null when no step did, as in a pipeline that couldn't start. */
async function failedStep({ url, auth, get }: Project, build: number): Promise<FailedStep | null> {
  const res = await fetchFrom(`${url}/_apis/build/builds/${build}/timeline?${API}`, auth, get);
  // A build that never ran a step has no timeline.
  if (res.status === 204) return null;
  const timeline: unknown = await res.json();
  const records = isObject(timeline) && Array.isArray(timeline.records) ? timeline.records.filter(isObject) : [];
  const [step] = records
    .filter((r) => r.type === "Task" && r.result === "failed" && isObject(r.log))
    .sort((a, b) => String(a.finishTime).localeCompare(String(b.finishTime)));
  if (!step || !isObject(step.log)) return null;
  const address = `${url}/_apis/build/builds/${build}/logs/${Number(step.log.id)}?${API}`;
  const log = await send(address, auth, get, { accept: "text/plain" });
  return {
    name: text(step.name, "a build's step"),
    ...aroundFailure(await log.text()),
    page: `&view=logs&j=${at(String(step.parentId))}&t=${at(String(step.id))}`,
  };
}

/** The branch a build ran on when it is your own, with its open pull request if it ran for one; null when it isn't. */
async function yourBranch(build: Json, project: Project): Promise<{ branch: string; pull: number | null } | null> {
  const { url, auth, get, you } = project;
  const ref = text(build.sourceBranch, "a build's branch");
  const repository = `${url}/_apis/git/repositories/${at(text(idOf(build.repository), "a build's repository"))}`;
  const asked = /^refs\/pull\/(\d+)\//.exec(ref);
  if (asked) {
    const pull = await getJson(`${repository}/pullrequests/${asked[1]}?${API}`, auth, get);
    if (pull.status !== "active" || idOf(pull.createdBy) !== you) return null;
    return { branch: text(pull.sourceRefName, "a branch").replace(HEADS, ""), pull: Number(asked[1]) };
  }
  if (!ref.startsWith(HEADS)) return null;
  const name = ref.replace(HEADS, "");
  const mine = `searchCriteria.status=active&searchCriteria.creatorId=${at(you)}&searchCriteria.sourceRefName=${at(ref)}`;
  const [open] = await listed(`${repository}/pullrequests?${mine}&${API}`, auth, get);
  if (typeof open?.pullRequestId === "number") return { branch: name, pull: open.pullRequestId };
  const { defaultBranch } = await getJson(`${repository}?${API}`, auth, get);
  // Everyone's, whoever made it.
  if (ref === defaultBranch) return null;
  const filter = at(ref.replace("refs/", ""));
  const found = (await listed(`${repository}/refs?filter=${filter}&${API}`, auth, get)).find((r) => r.name === ref);
  // One that is gone was merged or given up.
  return found && idOf(found.creator) === you ? { branch: name, pull: null } : null;
}

/** Which pipeline on which branch: a later build of the same replaces what an earlier one said. */
const lineOf = (b: Json) => `${idOf(b.definition)} ${b.sourceBranch}`;

/**
 * The latest build of each pipeline and branch that wasn't cancelled. By number, as they were asked for: an older one
 * that took longer says nothing about the newer commit.
 */
function latest(builds: Json[]): Json[] {
  const found = new Map<string, Json>();
  for (const b of builds.toSorted((a, b) => Number(b.id) - Number(a.id)))
    if (b.result !== "canceled" && !found.has(lineOf(b))) found.set(lineOf(b), b);
  return [...found.values()];
}

const FINISHED = "statusFilter=completed&queryOrder=finishTimeDescending";

type ReadBuild = Omit<FailedBuild, "organization" | "project" | "step" | "items">;

/** Your builds in one project; null when you may not see any there. */
async function yourBuilds({ url, auth, get, you }: Project, since: Date): Promise<Json[] | null> {
  const query = `requestedFor=${at(you)}&minTime=${since.toISOString()}&$top=${MOST}`;
  try {
    return await listed(`${url}/_apis/build/builds?${FINISHED}&${query}&${API}`, auth, get);
  } catch (err) {
    // The sign-in just answered for who you are, so it is a right that lacks.
    if (err instanceof DevOpsRefused && (err.status === 401 || err.status === 403)) return null;
    throw err;
  }
}

/** The latest build of the same pipeline and branch as `build`, when it failed on a branch of yours; else null. */
async function failedNow(build: Json, project: Project): Promise<ReadBuild | null> {
  const { url, auth, get } = project;
  const branch = await yourBranch(build, project);
  if (!branch) return null;
  // Someone else may have run it again since.
  const same = `definitions=${idOf(build.definition)}&branchName=${at(String(build.sourceBranch))}&$top=${LATEST}`;
  const [last = build] = latest(await listed(`${url}/_apis/build/builds?${FINISHED}&${same}&${API}`, auth, get));
  if (last.result !== "failed") return null;
  if (typeof last.id !== "number") throw new Error("Azure DevOps sent a build without a number");
  const definition = idOf(last.definition);
  if (typeof definition !== "number") throw new Error("Azure DevOps sent a build without its pipeline's number");
  return {
    repositoryId: text(idOf(last.repository), "a build's repository"),
    repository: text(isObject(last.repository) ? last.repository.name : null, "a repository's name"),
    id: last.id,
    pipeline: text(isObject(last.definition) ? last.definition.name : null, "a pipeline"),
    definition,
    ...branch,
    commit: text(last.sourceVersion, "a build's commit"),
    finished: text(last.finishTime, "when a build finished"),
    url: `${url}/_build/results?buildId=${last.id}`,
  };
}

/** The failed step of each build by its address and when it finished: its failed jobs can run again under the same number. */
export type KnownSteps = Map<string, FailedStep | null>;
const stepKey = (b: Pick<FailedBuild, "url" | "finished">) => `${b.url} ${b.finished}`;

/** Every other read would fail the same way. */
const isEveryones = (err: unknown) => err instanceof SignInRefused || err instanceof Unreachable;

async function stepOf(project: Project, build: ReadBuild, known: KnownSteps): Promise<FailedBuild["step"]> {
  const kept = known.get(stepKey(build));
  if (kept !== undefined) return kept;
  try {
    const step = await failedStep(project, build.id);
    known.set(stepKey(build), step);
    return step;
  } catch (err) {
    if (isEveryones(err)) throw err;
    return { error: reason(err) };
  }
}

/** The work items a build is for: those its pull request is linked to, else those its commits name. */
async function itemsOf({ url, auth, get }: Project, { id, pull, repositoryId }: ReadBuild): Promise<number[]> {
  const linked = async (to: string) =>
    (await listed(`${url}/_apis/${to}/workitems?${API}`, auth, get)).map((w) => Number(w.id));
  const ofPull = pull === null ? [] : await linked(`git/repositories/${at(repositoryId)}/pullRequests/${pull}`);
  return ofPull.length > 0 ? ofPull : linked(`build/builds/${id}`);
}

/** What was found, and why some of it is left out, if any is. */
type Found = { builds: FailedBuild[]; missing: string | null };

/** The failed builds among `yours`, one project's, that are on your branches. */
async function projectBuilds(
  yours: Json[],
  project: Project,
  names: Pick<FailedBuild, "organization" | "project">,
  known: KnownSteps,
): Promise<Found> {
  const builds: FailedBuild[] = [];
  let missing: string | null = null;
  for (const build of latest(yours)) {
    if (build.result !== "failed" || !isObject(build.repository) || build.repository.type !== "TfsGit") continue;
    let what = `Build ${build.id} in ${names.project}`;
    try {
      const found = await failedNow(build, project);
      if (!found) continue;
      const read: FailedBuild = { ...names, ...found, items: [], step: await stepOf(project, found, known) };
      builds.push(read);
      what = `What build ${found.id} in ${names.project} is for`;
      read.items = await itemsOf(project, found);
    } catch (err) {
      if (isEveryones(err)) throw err;
      // Such as one whose repository was deleted since.
      missing ??= `${what} couldn't be read: ${reason(err)}`;
    }
  }
  return { builds, missing };
}

/** The failed builds on your branches in one organization. */
async function organizationBuilds(
  organization: string,
  auth: string,
  get: typeof fetch,
  known: KnownSteps,
  since: Date,
): Promise<Found> {
  const base = `https://dev.azure.com/${at(organization)}`;
  const you = await yourId(organization, auth, get, new Map());
  const projects = await listed(`${base}/_apis/projects?stateFilter=wellFormed&$top=1000&${API}`, auth, get);
  const all: Found[] = [];
  const refused: string[] = [];
  for (const { id, name } of projects) {
    const names = { organization, project: text(name, "a project") };
    const project = { url: `${base}/${at(text(id, "a project"))}`, auth, get, you };
    const yours = await yourBuilds(project, since);
    if (yours) all.push(await projectBuilds(yours, project, names, known));
    else refused.push(names.project);
  }
  if (refused.length > 0 && all.length === 0)
    throw new Error("The token can't read your builds. Give it Build (Read).");
  const hidden = refused.length > 0 ? `You may not see the builds in ${refused.join(", ")}.` : null;
  return { builds: all.flatMap((p) => p.builds), missing: all.find((p) => p.missing)?.missing ?? hidden };
}

/**
 * The failed builds on your own branches in every organization, the last to fail first; one that can't be read is named
 * and the rest still come. `answered` says whether any could be read. `known` keeps the logs between reads.
 */
export async function readBuilds(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
  known: KnownSteps,
  now = new Date(),
): Promise<{ items: FailedBuild[]; failures: SyncFailure[]; answered: boolean }> {
  const items: FailedBuild[] = [];
  const failures: SyncFailure[] = [];
  let answered = false;
  const since = new Date(now.getTime() - DAYS * 86_400_000);
  for (const organization of organizations) {
    try {
      const { builds, missing } = await organizationBuilds(organization, auth, get, known, since);
      items.push(...builds);
      answered = true;
      if (missing !== null) failures.push({ organization, error: missing, partial: true });
    } catch (err) {
      failures.push({ organization, error: reason(err), partial: false });
    }
  }
  // Those of an organization that failed are read again: it is seldom, and nothing is lost.
  const shown = new Set(items.map(stepKey));
  for (const key of known.keys()) if (!shown.has(key)) known.delete(key);
  items.sort((a, b) => b.finished.localeCompare(a.finished));
  return { items, failures, answered };
}
