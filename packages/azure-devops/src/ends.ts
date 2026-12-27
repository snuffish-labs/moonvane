// Asks Azure DevOps how a pull request that left the inbox ended. No Electron import: callers pass `fetch` in.

import { isEnded, type PullEnd, type PullKey } from "@moonvane/pulls";
import { getJson } from "./get.js";

/** Asks Azure DevOps whether a pull request the inbox no longer has is over. */
export async function askEnd(key: PullKey, auth: string, fetcher: typeof fetch): Promise<PullEnd> {
  const org = encodeURIComponent(key.organization);
  const repo = encodeURIComponent(key.repositoryId);
  const url = `https://dev.azure.com/${org}/_apis/git/repositories/${repo}/pullRequests/${key.id}?api-version=7.1`;
  const { status } = await getJson(url, auth, fetcher);
  if (isEnded(status)) return status;
  if (status === "active") return "left";
  throw new Error(`Azure DevOps gave pull request ${key.id} no status`);
}
