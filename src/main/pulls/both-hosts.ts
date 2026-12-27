// Azure DevOps and GitHub as sessions, History and the window's page ask them: each pull request's own host answers.
// No Electron import: main passes both features in.

import type { AzureDevOps } from "@moonvane/azure-devops";
import type { GitHub } from "@moonvane/github";
import { hostOfKey, type PullEnd, type PullKey } from "@moonvane/pulls";
import type { ReadRules, ReviewPull } from "../sessions/sessions.js";

type Asked = "isTeammates" | "mayRead" | "reviewContext" | "branchOf" | "branchNews" | "reviewedIn" | "review";
type Hosts = {
  devOps: Pick<AzureDevOps, Asked | "endOf" | "state">;
  gitHub: Pick<GitHub, Asked | "endOf" | "readAt">;
};

export type BothHosts = ReadRules & {
  /** The pull request a folder is the worktree of, and what the list has of it now; null for any other folder. */
  reviewedIn: AzureDevOps["reviewedIn"];
  /** What its review session starts from; null when Settings has Claude read no code there. */
  review: AzureDevOps["review"];
  endOf(pull: ReviewPull): Promise<PullEnd | "unsure" | null>;
  /** When its host's pull requests were last read; null while they haven't been. */
  readAt(pull: Pick<PullKey, "repositoryId">): string | null;
};

export function bothHosts({ devOps, gitHub }: Hosts): BothHosts {
  const at = (key: Pick<PullKey, "repositoryId">) => (hostOfKey(key) === "github" ? gitHub : devOps);
  return {
    isTeammates: (cwd) => devOps.isTeammates(cwd) || gitHub.isTeammates(cwd),
    reviewedIn: (cwd) => devOps.reviewedIn(cwd) ?? gitHub.reviewedIn(cwd),
    mayRead: (pull) => at(pull).mayRead(pull),
    reviewContext: (pull) => at(pull).reviewContext(pull),
    branchOf: (pull) => at(pull).branchOf(pull),
    branchNews: (pull, since) => at(pull).branchNews(pull, since),
    review: (key) => at(key).review(key),
    endOf: (pull) => at(pull).endOf(pull),
    readAt: (pull) => {
      if (hostOfKey(pull) === "github") return gitHub.readAt();
      const inbox = devOps.state();
      return inbox.state === "synced" ? inbox.at : null;
    },
  };
}
