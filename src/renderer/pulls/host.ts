// Where a pull request lives (decision 2057): it changes the words GitHub has of its own, and nothing else in the list.

import type { Inbox, InboxPull, SyncFailure } from "@moonvane/azure-devops/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { hostOfKey, numberOfKey } from "@moonvane/pulls/protocol";

type Key = Pick<InboxPull, "repositoryId">;

/** Its number as its host writes one: `!1482`, or `#87` on GitHub. */
export const numberOf = numberOfKey;

export const onGitHub = (pull: Key) => hostOfKey(pull) === "github";

/** Your own on GitHub opens there: MoonVane works on none of those yet. */
export const opensOnGitHub = (pull: Key & Pick<InboxPull, "group">) => onGitHub(pull) && pull.group === "yours";

export const hostOf = (pull: Key) => (onGitHub(pull) ? "GitHub" : "Azure DevOps");

/** What you give as you finish a review. */
export const verdictWord = (pull: Key) => (onGitHub(pull) ? "verdict" : "vote");

/** What a link to its page there says. */
export const openThere = (pull: Key) => (onGitHub(pull) ? "Open on GitHub" : "Open in Azure DevOps");

/** One inbox for both places. */
export type BothInbox = Inbox & {
  /** Whether GitHub is read beside Azure DevOps or alone; absent when it isn't. */
  gitHub?: "too" | "alone";
  /** The place whose first read is still on its way, while the list is the other's. */
  reading?: string;
  /** When GitHub was read, beside Azure DevOps' `at`. */
  gitHubAt?: string;
  /** Why GitHub has no list, when Azure DevOps, which failed too, says so in `error`. */
  gitHubError?: string;
};

/** What went wrong with GitHub, and what it left out. */
function failuresOf({ read, error }: Extract<GitHubState, { state: "on" }>): SyncFailure[] {
  const failed = error === null ? [] : [{ error, partial: false, ...(read && { from: read.at }) }];
  const missing = (read?.missing ?? []).map((text) => ({ error: text, partial: true }));
  return [...failed, ...missing].map((f) => ({ host: "github", organization: "GitHub", ...f }));
}

/**
 * Both places' pull requests as one inbox. When only one of the two has a list, it shows, with what the other said over
 * it, or that it is still being read.
 */
export function bothInboxes(azure: Inbox, gitHub: GitHubState): BothInbox {
  if (gitHub.state === "off") return azure;
  const { read, error } = gitHub;
  const failures = failuresOf(gitHub);
  if (azure.state === "synced") {
    const pulls = [...azure.pulls, ...(read?.open ?? [])];
    const reading = read === null && error === null ? { reading: "GitHub" } : {};
    return {
      ...azure,
      gitHub: "too",
      pulls,
      failures: [...azure.failures, ...failures],
      ...reading,
      ...(read && { gitHubAt: read.at }),
    };
  }
  if (!read) return withoutGitHub(azure, error);
  if (azure.state === "failed") failures.unshift({ organization: "Azure DevOps", error: azure.error, partial: false });
  const list = { state: "synced" as const, at: read.at, pulls: read.open, failures, error: null };
  if (azure.state === "signed-out") return { ...list, gitHub: "alone" };
  return { ...list, gitHub: "too", ...(azure.state === "syncing" && { reading: "Azure DevOps" }) };
}

/** While neither has a list. `error`: why GitHub has none, null while its first read is on its way. */
function withoutGitHub(azure: Exclude<Inbox, { state: "synced" }>, error: string | null): BothInbox {
  if (azure.state === "syncing") return azure;
  if (azure.state === "failed") return error === null ? azure : { ...azure, gitHubError: error };
  return error === null ? { state: "syncing", gitHub: "alone" } : { state: "failed", error, gitHub: "alone" };
}
