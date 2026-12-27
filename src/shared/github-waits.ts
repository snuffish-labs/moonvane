// What waits for you on GitHub (plan GH10), as main and the window keep the same of Azure DevOps, so both go one way.

import type { Builds, Discussions } from "@moonvane/azure-devops/protocol";
import type { GitHubState } from "@moonvane/github/protocol";

const NO_TROUBLE = { error: null, signInRefused: false, offline: false, next: null } as const;

export function waitsOnGitHub(gitHub: GitHubState): { discussions: Discussions; builds: Builds } {
  if (gitHub.state === "off") return { discussions: { state: "signed-out" }, builds: { state: "signed-out" } };
  const { read, error } = gitHub;
  if (!read) {
    if (error === null) return { discussions: { state: "syncing" }, builds: { state: "syncing" } };
    const failed = { state: "failed", ...NO_TROUBLE, error } as const;
    return { discussions: failed, builds: failed };
  }
  const failures = (missing: string[]) => [
    ...(error === null ? [] : [{ organization: "GitHub", error, partial: false }]),
    ...(missing.length === 0 ? [] : [{ organization: "GitHub", error: missing.join(" "), partial: true }]),
  ];
  const { at, discussions, missingDiscussions, builds, missingBuilds } = read;
  return {
    discussions: {
      ...{ state: "synced", at, items: discussions, failures: failures(missingDiscussions) },
      ...NO_TROUBLE,
    },
    builds: { ...{ state: "synced", at, items: builds, failures: failures(missingBuilds) }, ...NO_TROUBLE },
  };
}
