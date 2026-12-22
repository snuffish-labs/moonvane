// Failed builds on your own branches (plan DO17), and the log of the step that failed. No Electron import, so tests
// pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { getJson, get as getText, type Json, repoUrl } from "./get.js";
import { isText, yourId } from "./item.js";
import type { Builds, FailedBuild, FailedStep, SyncFailure } from "./protocol.js";

const API = "api-version=7.1";
/** Your newest builds in a project that are looked at: an older failure has been seen, or its branch left. */
const RECENT = 50;
/** Lines kept of a long log, before and after its first error. */
const BEFORE = 200;
const AFTER = 100;
/** One line can be a whole minified file. */
const LINE = 500;

const at = encodeURIComponent;
const projectUrl = (b: { organization: string; project: string }) =>
  `https://dev.azure.com/${at(b.organization)}/${at(b.project)}/_apis`;

const listOf = (answer: Json): Json[] => {
  if (!Array.isArray(answer.value)) throw new Error("Azure DevOps sent no list of builds");
  return answer.value.filter(isObject);
};

const inside = (value: unknown, key: string): unknown => (isObject(value) ? value[key] : undefined);

/** The branch a build is of; a pull request's build runs on a merge that is no branch, so its source counts. */
function branchOf(build: Json): string | null {
  const ref = inside(build.triggerInfo, "pr.sourceBranch") ?? build.sourceBranch;
  return typeof ref === "string" && ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;
}

/** Whether you made the branch, and it isn't the one everybody merges to. */
async function isYours(
  repo: { organization: string; projectId: string; repositoryId: string },
  branch: string,
  me: string,
  auth: string,
  get: typeof fetch,
): Promise<boolean> {
  const url = repoUrl(repo);
  const [{ defaultBranch }, refs] = await Promise.all([
    getJson(`${url}?${API}`, auth, get),
    getJson(`${url}/refs?filter=${at(`heads/${branch}`)}&${API}`, auth, get),
  ]);
  if (defaultBranch === `refs/heads/${branch}`) return false;
  const ref = listOf(refs).find((r) => r.name === `refs/heads/${branch}`);
  return inside(ref?.creator, "id") === me;
}

/** The builds that failed on your own branches in a project and that no later one of the same pipeline followed. */
export async function failedBuilds(
  organization: string,
  project: string,
  me: string,
  auth: string,
  get: typeof fetch,
): Promise<FailedBuild[]> {
  const base = `${projectUrl({ organization, project })}/build/builds?${API}&statusFilter=completed&queryOrder=finishTimeDescending`;
  const builds = listOf(await getJson(`${base}&requestedFor=${at(me)}&$top=${RECENT}`, auth, get));
  const seen = new Set<string>();
  const failed: FailedBuild[] = [];
  for (const build of builds) {
    const branch = branchOf(build);
    const repositoryId = inside(build.repository, "id");
    const pipeline = inside(build.definition, "id");
    const key = `${repositoryId} ${pipeline} ${branch}`;
    if (branch === null || typeof repositoryId !== "string" || build.status !== "completed" || seen.has(key)) continue;
    seen.add(key);
    // Builds of repositories outside Azure DevOps have no branch to ask about here.
    if (build.result !== "failed" || inside(build.repository, "type") !== "TfsGit") continue;
    if (!(await isYours({ organization, projectId: project, repositoryId }, branch, me, auth, get))) continue;
    // Someone else may have run it again since. A branch's pull request builds are listed under the pull request.
    const later = `${base}&definitions=${pipeline}&branchName=${at(String(build.sourceBranch))}&$top=1`;
    const [latest] = listOf(await getJson(later, auth, get));
    if (latest && latest.id !== build.id && latest.result === "succeeded") continue;
    failed.push({
      organization,
      project,
      id: Number(build.id),
      pipeline: String(inside(build.definition, "name")),
      branch,
      commit: String(build.sourceVersion),
      repositoryId,
      finished: String(build.finishTime),
      url: String(inside(inside(build._links, "web"), "href")),
    });
  }
  return failed;
}

/** The failed builds on your branches in each project; one that can't be read is named and the rest still come. */
export async function readBuilds(
  projects: readonly { organization: string; project: string }[],
  auth: string,
  get: typeof fetch,
  you: Map<string, Promise<string>>,
): Promise<Builds> {
  const failures: SyncFailure[] = [];
  const read = await Promise.all(
    projects.map(async ({ organization, project }) => {
      try {
        return await failedBuilds(organization, project, await yourId(organization, auth, get, you), auth, get);
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err);
        failures.push({ organization, error: `builds in ${project}: ${why}`, partial: true });
        return [];
      }
    }),
  );
  return { failed: read.flat().sort((a, b) => b.finished.localeCompare(a.finished)), failures };
}

/** The build whose log the window asks for. */
export function buildKeyOf(value: unknown): Pick<FailedBuild, "organization" | "project" | "id"> {
  const { organization, project, id } = isObject(value) ? value : {};
  if (!isText(organization) || !isText(project) || !Number.isSafeInteger(id) || Number(id) < 1)
    throw new Error("A build is named by its organization, project and number");
  return { organization, project, id: Number(id) };
}

/** The part of a log around its first error, or its end, and how many lines were left out. */
export function cutLog(text: string): { log: string; left: number } {
  const lines = text.trimEnd().split("\n");
  const error = lines.findIndex((l) => l.includes("##[error]"));
  const middle = error === -1 ? lines.length : error;
  const kept = lines.slice(Math.max(0, middle - BEFORE), middle + AFTER);
  return {
    log: kept.map((l) => (l.length > LINE ? `${l.slice(0, LINE)}…` : l)).join("\n"),
    left: lines.length - kept.length,
  };
}

/** The step a build failed in and its log, cut when long; null when it failed before a step ran. */
export async function failedStep(
  build: Pick<FailedBuild, "organization" | "project" | "id">,
  auth: string,
  get: typeof fetch,
): Promise<FailedStep | null> {
  const base = `${projectUrl(build)}/build/builds/${build.id}`;
  const { records } = await getJson(`${base}/timeline?${API}`, auth, get);
  const failed = (Array.isArray(records) ? records.filter(isObject) : [])
    .filter((r) => r.type === "Task" && r.result === "failed" && isObject(r.log))
    // The steps after it often fail because it did.
    .sort((a, b) => String(a.finishTime).localeCompare(String(b.finishTime)));
  const [first] = failed;
  if (!first) return null;
  const res = await getText(`${base}/logs/${inside(first.log, "id")}?${API}`, auth, get);
  return { step: String(first.name), ...cutLog(await res.text()) };
}
