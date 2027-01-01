// Asks GitHub about a pull request that left the list: how it ended, and where it is while it is still open. No Electron import: callers pass `fetch` in.

import type { PullEnd } from "@moonvane/pulls";
import type { Pull } from "@moonvane/pulls/protocol";
import { commit } from "../api/parts.js";
import { askOfPull, type ReadPull } from "./pushes.js";

const NOW = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { state headRefOid } }
}`;

const ENDS: Record<string, PullEnd> = { MERGED: "completed", CLOSED: "abandoned", OPEN: "left" };

/** `pull` names its repository as it was when it was read last: GitHub follows one that was renamed since. */
export async function askEnd(
  pull: { organization: string; repository: string; id: number },
  token: string,
  get: typeof fetch,
): Promise<{ end: PullEnd; head: string | null }> {
  const { state, headRefOid } = await askOfPull(NOW, pull, null, token, get);
  const end = ENDS[String(state)];
  if (!end) throw new Error(`GitHub gave pull request ${pull.id} no state`);
  const head = typeof headRefOid === "string" && /^[0-9a-f]{40,64}$/.test(headRefOid) ? headRefOid : null;
  return { end, head };
}

/** A pull request that left the list, as its review keeps it: `me` is your login as the review began. */
export type LeftPull = Pick<Pull, "organization" | "repositoryId" | "id" | "repository" | "source"> & { me?: string };

/** One that left the list, to read and post on as `me`; throws unless GitHub says that it is open. */
export async function openPull(pull: LeftPull, me: string, token: string, get: typeof fetch): Promise<ReadPull> {
  const { state, headRefOid } = await askOfPull(NOW, pull, null, token, get);
  if (state !== "OPEN") throw new Error(`#${pull.id} isn't open any more`);
  return { ...pull, project: pull.organization, head: commit(headRefOid), me };
}
