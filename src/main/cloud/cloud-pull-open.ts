// Opening the pull request of a cloud session's branch on Azure DevOps (plan CA4). Nothing calls it but your press of
// Open pull request in the sheet that shows the title, the description and the branches (decision 0059).

import type { AzureDevOps } from "@moonvane/azure-devops";
import { isObject } from "@moonvane/core/json-file";
import { azureUrls, cloudHost } from "../../shared/cloud-host.js";
import { mostOn, type PullText } from "../../shared/cloud-pull-text.js";
import { HOSTS, type LandingHost } from "../../shared/landing.js";
import { azureRepoOf } from "../plans/phase-checks.js";
import { readAzurePull } from "./cloud-azure.js";
import type { Pull } from "./cloud-pull.js";
import type { CloudSession } from "./cloud-sessions.js";

/** The sheet's words, checked where they enter main. */
export function pullTextOf(v: unknown, host: LandingHost): PullText {
  const { title, description } = isObject(v) ? v : {};
  if (typeof title !== "string" || title.trim() === "" || typeof description !== "string")
    throw new Error("A pull request needs a title");
  const most = mostOn(host);
  if (title.length > most.title || description.length > most.description)
    throw new Error(
      `${HOSTS[host].name} takes a title of ${most.title} characters and a description of ${most.description} at most`,
    );
  return { title, description };
}

/** Opens it as a draft, as you; or gives the one the branch has already, with nothing sent. */
export async function openAzurePull(
  devOps: Pick<AzureDevOps, "pullFrom" | "openDraft">,
  session: Pick<CloudSession, "repository" | "branch" | "from" | "pushed" | "openedAt">,
  text: PullText,
): Promise<{ pull: Pull; already: boolean }> {
  const { repository, branch, from, pushed } = session;
  if (cloudHost(repository) !== "Azure DevOps") throw new Error("Claude opens the pull request on GitHub itself");
  if (!pushed) throw new Error("Nothing is pushed yet, so there is nothing to open a pull request from");
  if (!from) throw new Error("This clone didn't know the branch the session started from");
  // Asked now: Claude may have opened one since the row was read, and your words would not be on it.
  const there = await readAzurePull(devOps, session);
  if ("unread" in there) throw new Error(there.unread.why);
  if (there.pull) return { pull: there.pull, already: true };
  const { clone } = azureUrls(repository);
  const repo = azureRepoOf(clone);
  if (!repo) throw new Error(`${repository} is no repository in Azure DevOps`);
  const { pull: opened, already } = await devOps.openDraft({ ...repo, source: branch, target: from, ...text });
  const { id } = opened;
  return { pull: { number: id, url: `${clone}/pullrequest/${id}`, draft: true, said: null }, already };
}
