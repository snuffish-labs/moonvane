// GitHub Actions run actions (plan PA2): re-run failed jobs, cancel a running workflow run, list active workflows, and
// dispatch a manual workflow run on a chosen branch with optional inputs. No Electron import: callers pass `fetch`.

import { isObject } from "@moonvane/core/json-file";
import type { PipelineRunAsk, RunKey, RunnablePipeline, TriggeredRun } from "@moonvane/pulls/protocol";
import { count, inside, text } from "../api/parts.js";
import { postRest, read } from "../api/rest.js";

const wordOf = (v: unknown) => (typeof v === "string" ? v : null);

/** Re-runs failed jobs of a GitHub Actions workflow run. */
export async function rerunWorkflow(run: RunKey, token: string, get: typeof fetch): Promise<void> {
  await postRest(`/repos/${run.organization}/actions/runs/${run.id}/rerun-failed-jobs`, {}, token, get);
}

/** Cancels a queued or running GitHub Actions workflow run. */
export async function cancelWorkflow(run: RunKey, token: string, get: typeof fetch): Promise<void> {
  await postRest(`/repos/${run.organization}/actions/runs/${run.id}/cancel`, {}, token, get);
}

async function repoWorkflows(name: string, token: string, get: typeof fetch): Promise<RunnablePipeline[]> {
  const [{ body: repoBody }, { body: wfBody }] = await Promise.all([
    read(`/repos/${name}`, token, get),
    read(`/repos/${name}/actions/workflows?per_page=100`, token, get),
  ]);
  const defaultBranch = wordOf(inside(repoBody).default_branch) ?? "main";
  const own = name.slice(name.indexOf("/") + 1);
  const workflows = inside(wfBody).workflows;
  if (!Array.isArray(workflows)) return [];
  const out: RunnablePipeline[] = [];
  for (const w of workflows.filter(isObject)) {
    if (w.state !== "active") continue;
    out.push({
      organization: name,
      project: own,
      repository: own,
      id: count(w.id, "a workflow"),
      name: text(w.name, "a workflow"),
      path: wordOf(w.path),
      defaultBranch,
    });
  }
  return out;
}

/** Lists active GitHub Actions workflows across all tracked repositories. */
export async function listRunnableWorkflows(
  tracked: Record<string, string>,
  token: string,
  get: typeof fetch,
): Promise<RunnablePipeline[]> {
  const lists = await Promise.all(
    Object.values(tracked).map((name) => repoWorkflows(name, token, get).catch(() => [] as RunnablePipeline[])),
  );
  return lists.flat().sort((a, b) => a.organization.localeCompare(b.organization) || a.name.localeCompare(b.name));
}

/** Dispatches a manual `workflow_dispatch` run on `branch` with optional `inputs`. */
export async function dispatchWorkflow(ask: PipelineRunAsk, token: string, get: typeof fetch): Promise<TriggeredRun> {
  const hasInputs = ask.inputs !== undefined && Object.keys(ask.inputs).length > 0;
  await postRest(
    `/repos/${ask.organization}/actions/workflows/${ask.pipelineId}/dispatches`,
    { ref: ask.branch, ...(hasInputs && { inputs: ask.inputs }) },
    token,
    get,
  );
  return { id: null, url: null };
}
