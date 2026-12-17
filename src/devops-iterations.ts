// A teammate's pull request's pushes (plan M3 IT1): each iteration Azure DevOps keeps, with who pushed it and when,
// its commits and how many files it changed, for the review's Iterations tab. No Electron import: main passes `fetch`.

import type { Pull } from "@kladler/azure-devops/protocol";
import { isObject } from "@kladler/core/json-file";
import { getJson, type Json } from "./devops-get.js";

/** One push to the pull request, oldest is 1. `reviewed`: the one whose head your vote was on. */
export type PullIteration = {
  id: number;
  author: string;
  created: string;
  /** The source branch's commit at this push. */
  head: string;
  commits: { id: string; message: string }[];
  /** Files this push changed since the one before it (the first: since the target branch). */
  files: number;
  /** Their paths, without the leading slash (plan M3 PC1: a thread on one of them changed since it was written). */
  paths: string[];
  reviewed: boolean;
};

/** What finds a pull request's pushes in Azure DevOps. */
export type IterationsRef = Pick<Pull, "organization" | "projectId" | "repositoryId" | "id">;

const list = (data: Json, key: string) => (Array.isArray(data[key]) ? (data[key] as unknown[]).filter(isObject) : []);

/** A commit's first line: what the board lists. */
const subjectOf = (comment: unknown) => (typeof comment === "string" ? (comment.split("\n")[0] ?? "") : "");

/**
 * Whether `to` is the pull request's latest push (plan M3 PC3): Klådler's worktree holds only the latest, so Claude can
 * read no other.
 */
export async function isLatestPush(ref: IterationsRef, to: number, auth: string, fetcher: typeof fetch) {
  const at = (s: string) => encodeURIComponent(s);
  const pullUrl = `https://dev.azure.com/${at(ref.organization)}/${at(ref.projectId)}/_apis/git/repositories/${at(ref.repositoryId)}/pullRequests/${ref.id}`;
  const ids = list(await getJson(`${pullUrl}/iterations?api-version=7.1`, auth, fetcher), "value").map((i) => i.id);
  return ids.at(-1) === to;
}

/** The pull request's pushes, oldest first; `reviewedHead` is the head your vote was on, if you voted. */
export async function pullIterations(
  ref: IterationsRef,
  reviewedHead: string | null,
  auth: string,
  fetcher: typeof fetch,
): Promise<PullIteration[]> {
  const at = (s: string) => encodeURIComponent(s);
  const pullUrl = `https://dev.azure.com/${at(ref.organization)}/${at(ref.projectId)}/_apis/git/repositories/${at(ref.repositoryId)}/pullRequests/${ref.id}`;
  const iterations = list(await getJson(`${pullUrl}/iterations?api-version=7.1`, auth, fetcher), "value");
  const read: PullIteration[] = [];
  for (const it of iterations) {
    if (typeof it.id !== "number") continue;
    const id = it.id;
    const head =
      isObject(it.sourceRefCommit) && typeof it.sourceRefCommit.commitId === "string"
        ? it.sourceRefCommit.commitId
        : "";
    const commits = list(await getJson(`${pullUrl}/iterations/${id}/commits?api-version=7.1`, auth, fetcher), "value")
      .filter((c) => typeof c.commitId === "string")
      .map((c) => ({ id: String(c.commitId), message: subjectOf(c.comment) }));
    const changes = await getJson(
      `${pullUrl}/iterations/${id}/changes?$compareTo=${id - 1}&$top=2000&api-version=7.1`,
      auth,
      fetcher,
    );
    const paths = list(changes, "changeEntries").flatMap((e) =>
      // As in devops-diff.ts: no gitObjectType is a file; "tree" and "commit" aren't.
      isObject(e.item) &&
      (e.item.gitObjectType ?? "blob") === "blob" &&
      e.item.isFolder !== true &&
      typeof e.item.path === "string"
        ? [e.item.path.replace(/^\//, "")]
        : [],
    );
    read.push({
      id,
      author: isObject(it.author) && typeof it.author.displayName === "string" ? it.author.displayName : "Someone",
      created: typeof it.createdDate === "string" ? it.createdDate : "",
      head,
      commits,
      files: paths.length,
      paths,
      reviewed: reviewedHead !== null && head === reviewedHead,
    });
  }
  return read;
}
