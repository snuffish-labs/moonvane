// A teammate's pull request as the review view shows it (plan M3, R4): its latest iteration's changed files, their
// blobs fetched from Azure DevOps into a cache repository in the profile, and diffed as two git trees, so the view
// gets the same `FileDiff`s as a session's review. No Electron import: main passes `fetch` in.

import type { Pull } from "@kladler/azure-devops/protocol";
import { diffTrees, type FileDiff, hasBlob, storeBlob, treeOf } from "./diff.js";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** What finds a pull request's files in Azure DevOps. */
export type PullRef = Pick<Pull, "organization" | "projectId" | "repositoryId" | "id">;

const TIMEOUT_MS = 60_000;
const PAGE = 1000;

async function get(url: string, auth: string, fetcher: typeof fetch): Promise<Response> {
  const res = await fetcher(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status === 401 || res.status === 203) throw new Error("Azure DevOps refused the sign-in");
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
  return res;
}

async function getJson(url: string, auth: string, fetcher: typeof fetch): Promise<Json> {
  const data: unknown = await (await get(url, auth, fetcher)).json();
  if (!isObject(data)) throw new Error(`Azure DevOps sent no object for ${new URL(url).pathname}`);
  return data;
}

/** One changed file: where it was and is, and its blob on each side (absent where it was added or deleted). */
type Change = { path: string; oldPath: string; blob: string | null; oldBlob: string | null };

function changeOf(entry: Json): Change | null {
  const item = isObject(entry.item) ? entry.item : {};
  if (item.gitObjectType !== "blob" || typeof item.path !== "string") return null;
  const deleted = String(entry.changeType).includes("delete");
  const added = String(entry.changeType).includes("add");
  // Azure DevOps paths start at the repository's root with a slash; git's don't.
  const path = item.path.replace(/^\//, "");
  const oldPath = typeof entry.originalPath === "string" ? entry.originalPath.replace(/^\//, "") : path;
  const blob = !deleted && typeof item.objectId === "string" ? item.objectId : null;
  const oldBlob = !added && typeof item.originalObjectId === "string" ? item.originalObjectId : null;
  return { path, oldPath, blob, oldBlob };
}

/** The latest iteration's changes against the target branch, every page of them. */
async function changesOf(repoUrl: string, id: number, auth: string, fetcher: typeof fetch): Promise<Change[]> {
  const iterations = await getJson(`${repoUrl}/pullRequests/${id}/iterations?api-version=7.1`, auth, fetcher);
  const list = Array.isArray(iterations.value) ? iterations.value.filter(isObject) : [];
  const last = list.at(-1)?.id;
  if (typeof last !== "number") throw new Error(`Pull request ${id} has no iterations yet`);
  const changes: Change[] = [];
  // Azure DevOps may send fewer than asked for and say where to go on (`nextSkip`); no `nextSkip` is the last page.
  for (let skip = 0; ; ) {
    const url = `${repoUrl}/pullRequests/${id}/iterations/${last}/changes?$compareTo=0&$top=${PAGE}&$skip=${skip}&api-version=7.1`;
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

/** Fetches a blob into `repo` unless it is there, and checks it is the blob Azure DevOps named. */
async function fetchBlob(repoUrl: string, blob: string, auth: string, fetcher: typeof fetch, repo: string) {
  if (await hasBlob(repo, blob)) return;
  const res = await get(`${repoUrl}/blobs/${blob}?$format=octetstream&api-version=7.1`, auth, fetcher);
  const stored = await storeBlob(repo, Buffer.from(await res.arrayBuffer()));
  if (stored !== blob) throw new Error(`Azure DevOps sent other content for blob ${blob}`);
}

/** The pull request's changes as the review view's files; `repo` is the cache repository its blobs go into. */
export async function pullDiff(ref: PullRef, auth: string, fetcher: typeof fetch, repo: string): Promise<FileDiff[]> {
  const at = (s: string) => encodeURIComponent(s);
  const repoUrl = `https://dev.azure.com/${at(ref.organization)}/${at(ref.projectId)}/_apis/git/repositories/${at(ref.repositoryId)}`;
  const changes = await changesOf(repoUrl, ref.id, auth, fetcher);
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
