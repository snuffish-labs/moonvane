// Azure Pipelines actions (plan PA2): re-run failed stages or re-queue a build, cancel a running build, list runnable
// pipeline definitions, and trigger a manual run with branch and template parameters. No Electron import: callers pass `fetch`.

import { isObject } from "@moonvane/core/json-file";
import type { PipelineRunAsk, RunKey, RunnablePipeline, TriggeredRun } from "@moonvane/pulls/protocol";
import { getJson, type Json, postJson, send } from "../api/get.js";
import { listed, text } from "../pulls/pulls.js";
import type { KnownRuns } from "./runs.js";

const API = "api-version=7.1";
const at = encodeURIComponent;
const inside = (v: unknown): Json => (isObject(v) ? v : {});
const wordOf = (v: unknown) => (typeof v === "string" ? v : null);
const refName = (ref: string) => ref.replace(/^refs\/(heads|tags)\//, "");
const orgUrl = (organization: string) => `https://dev.azure.com/${at(organization)}`;
const projectUrl = (organization: string, project: string) => `${orgUrl(organization)}/${at(project)}/_apis`;
const buildUrl = ({ organization, project, id }: RunKey) => `${projectUrl(organization, project)}/build/builds/${id}`;

/** Stage identifiers from a build timeline whose outcome failed or was cancelled. */
async function failedStagesOf(run: RunKey, auth: string, get: typeof fetch): Promise<string[]> {
  const res = await send(`${buildUrl(run)}/timeline?${API}`, auth, get);
  if (res.status === 204) return [];
  const data: unknown = await res.json();
  const { records } = inside(data);
  if (!Array.isArray(records)) return [];
  return records
    .filter(isObject)
    .filter(
      (r) =>
        r.type === "Stage" &&
        (r.result === "failed" || r.result === "failedWithIssues" || r.result === "canceled") &&
        typeof r.identifier === "string" &&
        r.identifier.length > 0,
    )
    .map((r) => String(r.identifier));
}

/** Retries failed stages of a build in place, or queues a fresh run of the same pipeline and branch when no stage failed. */
export async function rerunBuild(run: RunKey, auth: string, get: typeof fetch): Promise<void> {
  const stages = await failedStagesOf(run, auth, get);
  if (stages.length > 0) {
    for (const stage of stages) {
      await send(`${buildUrl(run)}/stages/${at(stage)}?${API}`, auth, get, {
        method: "PATCH",
        body: { state: "retry", forceRetryAllJobs: false },
      });
    }
    return;
  }
  const build = await getJson(`${buildUrl(run)}?${API}`, auth, get);
  const definitionId = inside(build.definition).id;
  const sourceBranch = wordOf(build.sourceBranch);
  if (typeof definitionId !== "number" || !sourceBranch)
    throw new Error("Azure DevOps didn't say which pipeline or branch that build ran on");
  await postJson(
    `${projectUrl(run.organization, run.project)}/build/builds?${API}`,
    { definition: { id: definitionId }, sourceBranch },
    auth,
    get,
  );
}

/** Cancels a queued or running build in Azure Pipelines. */
export async function cancelBuild(run: RunKey, auth: string, get: typeof fetch): Promise<void> {
  await send(`${buildUrl(run)}?${API}`, auth, get, {
    method: "PATCH",
    body: { status: "cancelling" },
  });
}

type RepoInfo = { name: string; branch: string };

function repoMapOf(repos: readonly Json[], project: string): Map<string, RepoInfo> {
  const map = new Map<string, RepoInfo>();
  for (const r of repos) {
    if (typeof r.id !== "string") continue;
    const branch = wordOf(r.defaultBranch);
    map.set(r.id, { name: wordOf(r.name) ?? project, branch: branch ? refName(branch) : "main" });
  }
  return map;
}

function definitionOf(
  d: Json,
  organization: string,
  project: string,
  repoInfo: ReadonlyMap<string, RepoInfo>,
): RunnablePipeline | null {
  if (typeof d.id !== "number" || d.queueStatus === "disabled") return null;
  const repo = inside(d.repository);
  const known = typeof repo.id === "string" ? repoInfo.get(repo.id) : undefined;
  const repoBranch = wordOf(repo.defaultBranch);
  const folder = wordOf(d.path);
  return {
    organization,
    project,
    repository: wordOf(repo.name) ?? known?.name ?? project,
    id: d.id,
    name: text(d.name, "a pipeline definition"),
    path: folder && folder !== "\\" ? folder : null,
    defaultBranch: repoBranch ? refName(repoBranch) : (known?.branch ?? "main"),
  };
}

async function projectDefinitions(
  organization: string,
  project: string,
  auth: string,
  get: typeof fetch,
): Promise<RunnablePipeline[]> {
  const url = projectUrl(organization, project);
  const [defs, repos] = await Promise.all([
    listed(`${url}/build/definitions?includeLatestBuilds=false&${API}`, auth, get),
    listed(`${url}/git/repositories?${API}`, auth, get).catch(() => [] as Json[]),
  ]);
  const repoInfo = repoMapOf(repos, project);
  return defs
    .map((d) => definitionOf(d, organization, project, repoInfo))
    .filter((d): d is RunnablePipeline => d !== null);
}

/** Lists active build definitions across all projects in `organizations`. */
export async function listRunnablePipelines(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
  known: KnownRuns,
): Promise<RunnablePipeline[]> {
  const results: RunnablePipeline[] = [];
  for (const organization of organizations) {
    const cached = known.projects.get(organization)?.names;
    const projects =
      cached ??
      (await listed(`${orgUrl(organization)}/_apis/projects?stateFilter=wellFormed&$top=1000&${API}`, auth, get)).map(
        (p) => text(p.name, "a project"),
      );
    for (const project of projects) {
      const defs = await projectDefinitions(organization, project, auth, get).catch(() => [] as RunnablePipeline[]);
      results.push(...defs);
    }
  }
  return results.sort((a, b) => a.project.localeCompare(b.project) || a.name.localeCompare(b.name));
}

/** Triggers a manual run of an Azure Pipeline on `branch` with optional `templateParameters`. */
export async function triggerPipeline(ask: PipelineRunAsk, auth: string, get: typeof fetch): Promise<TriggeredRun> {
  const ref = ask.branch.startsWith("refs/") ? ask.branch : `refs/heads/${ask.branch}`;
  const hasInputs = ask.inputs !== undefined && Object.keys(ask.inputs).length > 0;
  const body = {
    resources: { repositories: { self: { refName: ref } } },
    ...(hasInputs && { templateParameters: ask.inputs }),
  };
  const answer = inside(
    await postJson(
      `${projectUrl(ask.organization, ask.project)}/pipelines/${ask.pipelineId}/runs?${API}`,
      body,
      auth,
      get,
    ),
  );
  const id = typeof answer.id === "number" ? answer.id : null;
  const webUrl = wordOf(inside(inside(answer._links).web).href);
  const fallbackUrl =
    id !== null ? `${orgUrl(ask.organization)}/${at(ask.project)}/_build/results?buildId=${id}` : null;
  return { id, url: webUrl ?? fallbackUrl };
}
