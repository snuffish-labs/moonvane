// Merging your own pull request in Azure DevOps (plan PL12, decision 0061). Nothing calls it but Merge in the dialog
// that says what will happen. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson, type PullRef, pullUrl, send } from "./get.js";

/** What you chose in the merge dialog, and the commit you saw when you chose it. */
export type MergeAsk = { head: string; squash: boolean; deleteBranch: boolean; closeTasks: boolean };

/** `merging`: Azure DevOps took it and is still at it, so a later sync says how it went. */
export type MergeState = "merged" | "merging";

/** The merge statuses that mean a merge Azure DevOps took came to nothing, for when it gives no reason of its own. */
const STOPPED: Record<string, string> = {
  conflicts: "it conflicts with the target branch",
  rejectedByPolicy: "a branch policy blocks it",
  failure: "the merge failed",
};

const LOOKS = 10;
const BETWEEN_LOOKS_MS = 1000;

const whyOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Merges the pull request at `ask.head`, then looks until Azure DevOps says how it went, since it answers before the
 * merge is done. Sends the merge at most once, and nothing when the branch has moved. Throws with why, and whether it
 * was merged as far as Azure DevOps says.
 */
export async function mergePull(ref: PullRef, ask: MergeAsk, auth: string, fetcher: typeof fetch): Promise<MergeState> {
  const url = `${pullUrl(ref)}?api-version=7.1`;
  await stillAsSeen(url, ref.id, ask.head, auth, fetcher);
  let status = 0;
  const noted: typeof fetch = async (...asked) => {
    const res = await fetcher(...asked);
    status = res.status;
    return res;
  };
  try {
    await send(url, auth, noted, {
      method: "PATCH",
      body: {
        status: "completed",
        lastMergeSourceCommit: { commitId: ask.head },
        completionOptions: {
          mergeStrategy: ask.squash ? "squash" : "noFastForward",
          deleteSourceBranch: ask.deleteBranch,
          transitionWorkItems: ask.closeTasks,
          bypassPolicy: false,
        },
      },
    });
  } catch (err) {
    if (err instanceof DevOpsRefused && status < 500) throw new Error(`${err.message}: !${ref.id} wasn't merged.`);
    // With no answer, or a server error, it may have been merged all the same. It isn't sent again.
    return outcome(url, ref.id, whyOf(err), auth, fetcher);
  }
  return outcome(url, ref.id, null, auth, fetcher);
}

/** Throws unless the pull request is open at the commit you saw. */
async function stillAsSeen(url: string, id: number, head: string, auth: string, fetcher: typeof fetch): Promise<void> {
  const now = await getJson(url, auth, fetcher).catch((err: unknown) => {
    throw new Error(`${whyOf(err)}: !${id} wasn't merged.`);
  });
  if (now.status === "completed") throw new Error(`!${id} is already merged.`);
  if (now.status === "abandoned") throw new Error(`!${id} is abandoned, so it wasn't merged.`);
  // Microsoft doesn't document that Azure DevOps checks the commit it is sent, so it is compared here too.
  if (!isObject(now.lastMergeSourceCommit) || now.lastMergeSourceCommit.commitId !== head)
    throw new Error(
      `The branch has a new push you haven't seen, so !${id} wasn't merged. Look at it, then merge again.`,
    );
}

/** How a merge that was sent went; `lost` is why Azure DevOps' answer to it says nothing, or null when it took it. */
async function outcome(
  url: string,
  id: number,
  lost: string | null,
  auth: string,
  fetcher: typeof fetch,
): Promise<MergeState> {
  let status: unknown;
  for (let look = 0; look < LOOKS; look++) {
    if (look > 0) await new Promise((resolve) => setTimeout(resolve, BETWEEN_LOOKS_MS));
    const now = await getJson(url, auth, fetcher).catch((err: unknown) => {
      const what = lost ? "It may have been merged" : "Azure DevOps took the merge, but how it went couldn't be read";
      throw new Error(`${lost ?? whyOf(err)}: ${what}. Check !${id} before merging again.`);
    });
    status = now.status;
    if (status === "completed" && now.mergeStatus === "succeeded") return "merged";
    const stopped = STOPPED[String(now.mergeStatus)];
    if (status === "active" && stopped) {
      const said = typeof now.mergeFailureMessage === "string" ? now.mergeFailureMessage : "";
      throw new Error(`Azure DevOps stopped the merge: ${said || stopped}. !${id} wasn't merged.`);
    }
  }
  if (lost && status !== "completed") throw new Error(`${lost}: !${id} is still open. Check it before merging again.`);
  return "merging";
}

/** The window's merge, checked where it enters main: the commit you saw and your three choices. */
export function mergeOf(value: unknown): MergeAsk {
  const { head, squash, deleteBranch, closeTasks } = (
    typeof value === "object" && value !== null ? value : {}
  ) as Record<string, unknown>;
  if (
    typeof head !== "string" ||
    !/^[0-9a-f]{40,64}$/.test(head) ||
    typeof squash !== "boolean" ||
    typeof deleteBranch !== "boolean" ||
    typeof closeTasks !== "boolean"
  )
    throw new Error("A merge needs the commit you saw and whether to squash, delete the branch and close its tasks");
  return { head, squash, deleteBranch, closeTasks };
}
