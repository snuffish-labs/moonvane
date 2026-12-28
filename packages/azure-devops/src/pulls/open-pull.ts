// Opening a draft pull request from a branch that was just pushed (plan CO14, decision 0088). Nothing calls it but your
// press of Push in this order on a coordinator's Landing, or of Open pull request on a cloud session (plan CA4). No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import type { PullKey } from "@moonvane/pulls";
import { getJson, postJson, repoUrl } from "../api/get.js";
import type { Pull } from "../protocol.js";

/** What it is opened with; branches without `refs/heads/`. Azure DevOps takes the project and repository by name too. */
export type DraftPull = Pick<Pull, "organization" | "project" | "repository" | "source" | "target" | "title"> & {
  description: string;
};

/** The most Azure DevOps takes of each. */
const TITLE_CHARS = 400;
const DESCRIPTION_CHARS = 4000;

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

function keyOf(organization: string, data: unknown): PullKey {
  const { pullRequestId: id, repository } = isObject(data) ? data : {};
  if (typeof id !== "number" || !isObject(repository) || typeof repository.id !== "string")
    throw new Error("Azure DevOps didn't say which pull request it opened");
  return { organization, repositoryId: repository.id, id };
}

/** `already`: it was open before, with other words than these. */
export type OpenedPull = { pull: PullKey; already: boolean };

/** Opens it as a draft, or gives the one that is open from that branch into that target already. */
export async function openDraft(ask: DraftPull, auth: string, fetcher: typeof fetch): Promise<OpenedPull> {
  const { organization, project, repository, title, description } = ask;
  const url = `${repoUrl({ organization, projectId: project, repositoryId: repository })}/pullrequests`;
  const [sourceRefName, targetRefName] = [`refs/heads/${ask.source}`, `refs/heads/${ask.target}`];
  const query = new URLSearchParams({
    ...{ "searchCriteria.status": "active", "api-version": "7.1" },
    ...{ "searchCriteria.sourceRefName": sourceRefName, "searchCriteria.targetRefName": targetRefName },
  });
  const openNow = async (): Promise<PullKey | null> => {
    const { value } = await getJson(`${url}?${query}`, auth, fetcher);
    if (!Array.isArray(value)) throw new Error("Azure DevOps sent no pull requests");
    return value.length === 0 ? null : keyOf(organization, value[0]);
  };
  const there = await openNow();
  if (there) return { pull: there, already: true };
  const body = {
    ...{ sourceRefName, targetRefName, isDraft: true },
    ...{ title: cut(title, TITLE_CHARS), description: cut(description, DESCRIPTION_CHARS) },
  };
  try {
    const pull = keyOf(organization, await postJson(`${url}?api-version=7.1`, body, auth, fetcher));
    return { pull, already: false };
  } catch (err) {
    // Its answer can have been lost on the way, so the error is only said when it isn't there.
    const arrived = await openNow().catch(() => null);
    if (arrived) return { pull: arrived, already: false };
    throw err;
  }
}
