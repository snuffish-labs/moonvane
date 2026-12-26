// A cloud session's pull request on Azure DevOps, which Claude opens when you ask it to (plan CA3), read with MoonVane's
// own sign-in there. What Claude says is in the branch's commits (decision 1639), so its comments aren't read.

import type { AzureDevOps } from "@moonvane/azure-devops";
import { azureUrls } from "../../shared/cloud-host.js";
import { azureRepoOf } from "../plans/phase-checks.js";
import { CLOCKS_APART_MS, type PullRead } from "./cloud-pull.js";
import type { CloudSession } from "./cloud-sessions.js";

export async function readAzurePull(
  devOps: Pick<AzureDevOps, "pullFrom">,
  { repository, branch, openedAt }: Pick<CloudSession, "repository" | "branch" | "openedAt">,
): Promise<PullRead> {
  try {
    const { clone } = azureUrls(repository);
    const repo = azureRepoOf(clone);
    if (!repo) throw new Error(`${repository} is no repository in Azure DevOps`);
    const pull = await devOps.pullFrom({ ...repo, source: branch, since: openedAt - CLOCKS_APART_MS });
    if (!pull) return { pull: null };
    return { pull: { number: pull.id, url: `${clone}/pullrequest/${pull.id}`, draft: pull.draft, said: null } };
  } catch (err) {
    return { unread: { kind: "failed", why: err instanceof Error ? err.message : String(err) } };
  }
}
