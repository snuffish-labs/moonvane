// Asks GitHub how a pull request that left the list ended. No Electron import: callers pass `fetch` in.

import type { PullEnd } from "@moonvane/pulls";
import { askOfPull } from "./pushes.js";

const ENDS: Record<string, PullEnd> = { MERGED: "completed", CLOSED: "abandoned", OPEN: "left" };

/** `pull` names its repository as it was when it was read last: GitHub follows one that was renamed since. */
export async function askEnd(
  pull: { organization: string; repository: string; id: number },
  token: string,
  get: typeof fetch,
): Promise<PullEnd> {
  const query = `query ($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) { pullRequest(number: $number) { state } }
  }`;
  const { state } = await askOfPull(query, pull, null, token, get);
  const end = ENDS[String(state)];
  if (!end) throw new Error(`GitHub gave pull request ${pull.id} no state`);
  return end;
}
