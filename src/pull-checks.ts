// The `azdo.prChecks` surface feed: the checks of the pull request open from a session's branch, from the PR inbox as
// it last synced. It asks Azure DevOps for nothing itself, so a surface can read it every few seconds.

import type { Inbox, Policy } from "@moonvane/azure-devops/protocol";
import { git } from "@moonvane/core/diff";
import { isAzureDevOps, originOf, pullFrom } from "./phase-checks.js";

type BranchChecks = {
  /** Null when no open pull request of the inbox is from this branch. */
  pull: { id: number; title: string; url: string } | null;
  build: "passed" | "failed" | "running" | "none";
  passed: number;
  required: number;
  list: (Policy & { id: string })[];
  /** When the inbox last synced, ISO, and why the latest sync since then failed. */
  at: string;
  syncError: string | null;
};

/** Each check with an `id`, so a comment on one follows it when its state changes; two can share a name. */
function withIds(list: Policy[]): BranchChecks["list"] {
  const seen = new Map<string, number>();
  return list.map((policy) => {
    const n = (seen.get(policy.name) ?? 0) + 1;
    seen.set(policy.name, n);
    return { id: n === 1 ? policy.name : `${policy.name} (${n})`, ...policy };
  });
}

/** Throws with the reason when the checks can't be known, which the surface shows. */
export async function pullChecks(cwd: string, inbox: Inbox): Promise<BranchChecks> {
  const remote = await originOf(cwd);
  if (!isAzureDevOps(remote)) throw new Error("This folder's repository isn't in Azure DevOps");
  if (inbox.state === "signed-out") throw new Error("Not signed in to Azure DevOps");
  if (inbox.state === "syncing") throw new Error("Waiting for the first sync with Azure DevOps");
  if (inbox.state === "failed") throw new Error(inbox.error);

  const branch = (await git(cwd, ["branch", "--show-current"])).trim();
  const synced = { at: inbox.at, syncError: inbox.error };
  const pull = pullFrom(remote, branch, inbox.pulls);
  if (!pull) return { pull: null, build: "none", passed: 0, required: 0, list: [], ...synced };
  if ("error" in pull.checks) throw new Error(pull.checks.error);
  const { build, policies, list } = pull.checks;
  return {
    pull: { id: pull.id, title: pull.title, url: pull.url },
    build,
    ...policies,
    list: withIds(list),
    ...synced,
  };
}
