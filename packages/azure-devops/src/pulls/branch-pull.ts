// The pull request of a branch that MoonVane didn't open and no sync may know (plan CA3): a cloud session's, which Claude
// opens when you ask it to. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { getJson, repoUrl } from "../api/get.js";
import type { DraftPull } from "./open-pull.js";

/**
 * A repository by its names, and a branch in it without `refs/heads/`. A branch's name can have been used before, so
 * pull requests from before `since` are another's.
 */
export type BranchOf = Pick<DraftPull, "organization" | "project" | "repository" | "source"> & { since: number };

/**
 * A branch's pull request with its latest commit (null until Azure DevOps has one), and how and when it ended, and for
 * which branch it was, once it was completed or abandoned.
 */
export type PullOf = {
  id: number;
  draft: boolean;
  head: string | null;
  ended?: { how: "merged" | "closed"; at: number; into: string };
};

/** The branch's open pull request, else the newest that is completed or abandoned; null when it never had one. */
export async function pullFrom(
  { organization, project, repository, source, since }: BranchOf,
  auth: string,
  fetcher: typeof fetch,
): Promise<PullOf | null> {
  const query = new URLSearchParams({
    ...{ "searchCriteria.sourceRefName": `refs/heads/${source}`, "searchCriteria.status": "all" },
    "api-version": "7.1",
  });
  const url = `${repoUrl({ organization, projectId: project, repositoryId: repository })}/pullrequests?${query}`;
  const { value } = await getJson(url, auth, fetcher);
  if (!Array.isArray(value)) throw new Error("Azure DevOps sent no pull requests");
  const pulls = value.map((pull) => {
    const {
      pullRequestId: id,
      isDraft: draft,
      status,
      creationDate,
      closedDate,
      targetRefName,
      lastMergeSourceCommit: commit,
    } = isObject(pull) ? pull : {};
    const at = typeof creationDate === "string" ? Date.parse(creationDate) : Number.NaN;
    if (typeof id !== "number" || typeof draft !== "boolean" || Number.isNaN(at))
      throw new Error("Azure DevOps didn't say a pull request's number, whether it is a draft and when it was opened");
    const head = isObject(commit) && typeof commit.commitId === "string" ? commit.commitId : null;
    return { id, draft, head, at, status, closedDate, into: targetRefName };
  });
  const isOpen = (p: (typeof pulls)[number]) => Number(p.status === "active");
  const [first] = pulls.filter((p) => p.at >= since).toSorted((a, b) => isOpen(b) - isOpen(a) || b.id - a.id);
  if (!first) return null;
  const { id, draft, head, status, closedDate, into } = first;
  if (status !== "completed" && status !== "abandoned") return { id, draft, head };
  const at = typeof closedDate === "string" ? Date.parse(closedDate) : Number.NaN;
  if (Number.isNaN(at) || typeof into !== "string")
    throw new Error("Azure DevOps didn't say when a pull request was completed or abandoned, and for which branch");
  const how = status === "completed" ? "merged" : "closed";
  return { id, draft, head, ended: { how, at, into: into.replace("refs/heads/", "") } };
}
