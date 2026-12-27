// How the pull requests you reviewed ended, asked of Azure DevOps once one has left the inbox and kept in
// pull-ends.json in the profile, so History still says it later. No Electron import, so tests use real files.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { PullKey } from "@moonvane/pulls";
import { getJson, type PullRef } from "./get.js";

/** How a pull request ended, or `left`: it is still open, and no longer asks you for a review. */
export type PullEnd = "completed" | "abandoned" | "left";

/** Each pull request that ended, by its key. */
export type PullEnds = Record<string, Exclude<PullEnd, "left">>;

const isEnded = (v: unknown): v is PullEnds[string] => v === "completed" || v === "abandoned";

export const endKey = (p: PullKey) => `${p.organization}/${p.repositoryId}/${p.id}`;

/** A pull request by its key alone, as Azure DevOps has it now, with its project's id, and whether it is over. */
async function askPull(
  key: PullKey,
  auth: string,
  fetcher: typeof fetch,
): Promise<{ end: PullEnd; projectId: unknown }> {
  const org = encodeURIComponent(key.organization);
  const repo = encodeURIComponent(key.repositoryId);
  const url = `https://dev.azure.com/${org}/_apis/git/repositories/${repo}/pullRequests/${key.id}?api-version=7.1`;
  const { status, repository } = await getJson(url, auth, fetcher);
  const project = isObject(repository) && isObject(repository.project) ? repository.project : {};
  if (isEnded(status)) return { end: status, projectId: project.id };
  if (status === "active") return { end: "left", projectId: project.id };
  throw new Error(`Azure DevOps gave pull request ${key.id} no status`);
}

/** Asks Azure DevOps whether a pull request the inbox no longer has is over. */
export const askEnd = async (key: PullKey, auth: string, fetcher: typeof fetch): Promise<PullEnd> =>
  (await askPull(key, auth, fetcher)).end;

/** What finds a pull request that isn't in the inbox, asked of Azure DevOps now; throws when it isn't open any more. */
export async function openPull(key: PullKey, auth: string, fetcher: typeof fetch): Promise<PullRef> {
  const { end, projectId } = await askPull(key, auth, fetcher);
  if (end !== "left") throw new Error(`!${key.id} was ${end}`);
  if (typeof projectId !== "string") throw new Error(`Azure DevOps gave pull request ${key.id} no project`);
  return { ...key, projectId };
}

export async function readEnds(file: string): Promise<PullEnds> {
  const data = await readJsonFile(file);
  if (data === undefined) return {};
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  return Object.fromEntries(Object.entries(data).filter((e): e is [string, PullEnds[string]] => isEnded(e[1])));
}

export const writeEnds = (file: string, ends: PullEnds) => writeJsonAtomic(file, ends);
