// The `azdo.prChecks` surface feed: the checks of the pull requests open from a session's branch, from the PR inbox as
// it last synced. It asks Azure DevOps for nothing itself, so a surface can read it every few seconds.

import type { Checks, Inbox, InboxPull, Policy } from "@moonvane/azure-devops/protocol";
import { git } from "@moonvane/core/diff";
import { azureRepoOf, originOf, pullsFrom } from "../plans/phase-checks.js";

type PullChecks = { id: number; title: string; url: string; target: string } & (
  | { build: Extract<Checks, { build: unknown }>["build"]; passed: number; required: number; list: Policy[] }
  | { error: string }
);

type BranchChecks = {
  pulls: PullChecks[];
  /** When the inbox last synced, ISO, and why the latest sync since then failed. */
  at: string;
  syncError: string | null;
};

function checksIn({ id, title, url, target, checks }: InboxPull): PullChecks {
  const pull = { id, title, url, target };
  if ("error" in checks) return { ...pull, error: checks.error };
  return { ...pull, build: checks.build, ...checks.policies, list: checks.list };
}

/** Throws with the reason when the checks can't be known, which the surface shows. */
export async function pullChecks(cwd: string, inbox: Inbox): Promise<BranchChecks> {
  const repo = azureRepoOf(await originOf(cwd));
  if (!repo) throw new Error("This folder's repository isn't in Azure DevOps");
  if (inbox.state === "signed-out") throw new Error("Not signed in to Azure DevOps");
  if (inbox.state === "syncing") throw new Error("Waiting for the first sync with Azure DevOps");
  if (inbox.state === "failed") throw new Error(inbox.error);
  // The last run's list: a build has run since, for all it knows.
  if (inbox.kept) throw new Error(inbox.error ?? "Waiting for the first sync with Azure DevOps");

  const branch = (await git(cwd, ["branch", "--show-current"])).trim();
  const pulls = pullsFrom(repo, branch, inbox.pulls).map(checksIn);
  const unread = inbox.failures.find((f) => f.organization.toLowerCase() === repo.organization);
  // The branch's pull request may be among those the sync couldn't read, so "none" would be a guess.
  if (pulls.length === 0 && unread) throw new Error(unread.error);
  return { pulls, at: inbox.at, syncError: inbox.error };
}
