// A teammate's pull request as the review view shows it (plan M3, R4): its latest iteration's changed files, their
// blobs fetched from Azure DevOps into a cache repository in the profile, and diffed as two git trees, so the view
// gets the same `FileDiff`s as a session's review. No Electron import: main passes `fetch` in.

import type { Pull } from "@kladler/azure-devops/protocol";
import { diffTrees, type FileDiff, hasBlob, storeBlob, treeOf } from "@kladler/core";
import { isObject } from "@kladler/core/json-file";
import { get, getJson, type Json } from "./devops-get.js";

/**
 * Two pushes to compare (plan M3 IT3): what changed from iteration `from` (0: the target branch) to iteration `to`.
 */
export type PushRange = { from: number; to: number };

/** The window's range, checked where it enters main: none, or two pushes with `from` before `to`. */
export function rangeOf(value: unknown): PushRange | null {
  if (value === undefined || value === null) return null;
  const { from, to } = (typeof value === "object" ? value : {}) as Record<string, unknown>;
  if (!(Number.isInteger(from) && Number.isInteger(to) && (from as number) >= 0 && (to as number) > (from as number)))
    throw new Error("A range of pushes is two iterations, the first before the second");
  return { from: from as number, to: to as number };
}

/** What finds a pull request's files in Azure DevOps. */
export type PullRef = Pick<Pull, "organization" | "projectId" | "repositoryId" | "id">;

const PAGE = 1000;

/** One changed file: where it was and is, and its blob on each side (absent where it was added or deleted). */
type Change = { path: string; oldPath: string; blob: string | null; oldBlob: string | null };

function changeOf(entry: Json): Change | null {
  const item = isObject(entry.item) ? entry.item : {};
  // A pull request's change entries carry no gitObjectType on a file. A folder says isFolder, or "tree"; a submodule
  // says "commit".
  if ((item.gitObjectType ?? "blob") !== "blob" || item.isFolder === true || typeof item.path !== "string") return null;
  const deleted = String(entry.changeType).includes("delete");
  const added = String(entry.changeType).includes("add");
  // Azure DevOps paths start at the repository's root with a slash; git's don't.
  const path = item.path.replace(/^\//, "");
  const oldPath = typeof entry.originalPath === "string" ? entry.originalPath.replace(/^\//, "") : path;
  // Azure DevOps can send an object id in capitals; git names objects in lower case, and the hash check compares them.
  const blob = !deleted && typeof item.objectId === "string" ? item.objectId.toLowerCase() : null;
  const oldBlob = !added && typeof item.originalObjectId === "string" ? item.originalObjectId.toLowerCase() : null;
  return { path, oldPath, blob, oldBlob };
}

/**
 * The changes from one push to another, every page of them: by default the latest iteration's against the target
 * branch.
 */
async function changesOf(
  repoUrl: string,
  id: number,
  range: PushRange | null,
  auth: string,
  fetcher: typeof fetch,
): Promise<Change[]> {
  const { from, to: last } = range ?? { from: 0, to: await lastIteration(repoUrl, id, auth, fetcher) };
  const changes: Change[] = [];
  // Azure DevOps may send fewer than asked for and say where to go on (`nextSkip`); no `nextSkip` is the last page.
  for (let skip = 0; ; ) {
    const url = `${repoUrl}/pullRequests/${id}/iterations/${last}/changes?$compareTo=${from}&$top=${PAGE}&$skip=${skip}&api-version=7.1`;
    const page = await getJson(url, auth, fetcher);
    const entries = Array.isArray(page.changeEntries) ? page.changeEntries.filter(isObject) : [];
    for (const e of entries) {
      const change = changeOf(e);
      if (change) changes.push(change);
    }
    if (typeof page.nextSkip !== "number" || page.nextSkip <= skip) return changes;
    skip = page.nextSkip;
  }
}

async function lastIteration(repoUrl: string, id: number, auth: string, fetcher: typeof fetch): Promise<number> {
  const iterations = await getJson(`${repoUrl}/pullRequests/${id}/iterations?api-version=7.1`, auth, fetcher);
  const list = Array.isArray(iterations.value) ? iterations.value.filter(isObject) : [];
  const last = list.at(-1)?.id;
  if (typeof last !== "number") throw new Error(`Pull request ${id} has no iterations yet`);
  return last;
}

/** Fetches a blob into `repo` unless it is there, and checks it is the blob Azure DevOps named. */
async function fetchBlob(repoUrl: string, blob: string, auth: string, fetcher: typeof fetch, repo: string) {
  if (await hasBlob(repo, blob)) return;
  const res = await get(`${repoUrl}/blobs/${blob}?$format=octetstream&api-version=7.1`, auth, fetcher);
  const stored = await storeBlob(repo, Buffer.from(await res.arrayBuffer()));
  if (stored !== blob) throw new Error(`Azure DevOps sent other content for blob ${blob}`);
}

/**
 * The pull request's changes as the review view's files, all of them or from one push to another; `repo` is the cache
 * repository its blobs go into.
 */
export async function pullDiff(
  ref: PullRef,
  range: PushRange | null,
  auth: string,
  fetcher: typeof fetch,
  repo: string,
): Promise<FileDiff[]> {
  const at = (s: string) => encodeURIComponent(s);
  const repoUrl = `https://dev.azure.com/${at(ref.organization)}/${at(ref.projectId)}/_apis/git/repositories/${at(ref.repositoryId)}`;
  const changes = await changesOf(repoUrl, ref.id, range, auth, fetcher);
  for (const c of changes) {
    for (const blob of [c.oldBlob, c.blob]) if (blob) await fetchBlob(repoUrl, blob, auth, fetcher, repo);
  }
  const before = await treeOf(
    repo,
    changes.flatMap((c) => (c.oldBlob ? [{ path: c.oldPath, blob: c.oldBlob }] : [])),
  );
  const after = await treeOf(
    repo,
    changes.flatMap((c) => (c.blob ? [{ path: c.path, blob: c.blob }] : [])),
  );
  return diffTrees(repo, before, after);
}
