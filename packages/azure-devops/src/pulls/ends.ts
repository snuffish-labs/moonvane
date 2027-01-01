// Asks Azure DevOps how a pull request that left the inbox ended. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { isEnded, type PullEnd, type PullKey } from "@moonvane/pulls";
import { getJson, type PullRef } from "../api/get.js";

/** A pull request by its key alone, as Azure DevOps has it now, with its project's id, last commit, and whether it is over. */
async function askPull(
  key: PullKey,
  auth: string,
  fetcher: typeof fetch,
): Promise<{ end: PullEnd; head: string | null; projectId: unknown }> {
  const org = encodeURIComponent(key.organization);
  const repo = encodeURIComponent(key.repositoryId);
  const url = `https://dev.azure.com/${org}/_apis/git/repositories/${repo}/pullRequests/${key.id}?api-version=7.1`;
  const { status, repository, lastMergeSourceCommit } = await getJson(url, auth, fetcher);
  const project = isObject(repository) && isObject(repository.project) ? repository.project : {};
  const head =
    isObject(lastMergeSourceCommit) &&
    typeof lastMergeSourceCommit.commitId === "string" &&
    /^[0-9a-f]{40,64}$/.test(lastMergeSourceCommit.commitId)
      ? lastMergeSourceCommit.commitId
      : null;
  if (isEnded(status)) return { end: status, head, projectId: project.id };
  if (status === "active") return { end: "left", head, projectId: project.id };
  throw new Error(`Azure DevOps gave pull request ${key.id} no status`);
}

/** Asks Azure DevOps whether a pull request the inbox no longer has is over, and its last source commit. */
export const askEnd = async (
  key: PullKey,
  auth: string,
  fetcher: typeof fetch,
): Promise<{ end: PullEnd; head: string | null }> => {
  const { end, head } = await askPull(key, auth, fetcher);
  return { end, head };
};

/** What finds a pull request that isn't in the inbox, asked of Azure DevOps now; throws when it isn't open any more. */
export async function openPull(key: PullKey, auth: string, fetcher: typeof fetch): Promise<PullRef> {
  const { end, projectId } = await askPull(key, auth, fetcher);
  if (end !== "left") throw new Error(`!${key.id} was ${end}`);
  if (typeof projectId !== "string") throw new Error(`Azure DevOps gave pull request ${key.id} no project`);
  return { ...key, projectId };
}
