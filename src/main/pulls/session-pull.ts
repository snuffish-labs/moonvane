// Opening a draft pull request on Azure DevOps from a local session's pushed branch.
// Nothing here sends until the user confirms in the Open PR sheet.

import type { AzureDevOps } from "@moonvane/azure-devops";
import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import { git } from "@moonvane/core/diff";
import { DESCRIPTION_MAX, type PullText, TITLE_MAX } from "../../shared/cloud-pull-text.js";
import { pullTextOf } from "../cloud/cloud-pull-open.js";
import { azureRepoOf, originOf, pullsFrom } from "../plans/phase-checks.js";

/** A session's pushed branch that can open a draft pull request on Azure DevOps. */
export type SessionPullTarget = {
  organization: string;
  project: string;
  repository: string;
  source: string;
  target: string;
  /** How many commits the pushed branch has that the target doesn't, as of the last fetch or push. */
  commits: number;
  /** Pre-filled title for the sheet (editable before sending). */
  title: string;
  /** Pre-filled description for the sheet (editable before sending). */
  description: string;
};

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

async function defaultTargetOf(cwd: string): Promise<string | null> {
  const head = (await git(cwd, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).catch(() => "")).trim();
  if (head.startsWith("origin/")) return head.slice("origin/".length);
  for (const branch of ["main", "master"]) {
    const ok = await git(cwd, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`])
      .then(() => true)
      .catch(() => false);
    if (ok) return branch;
  }
  return null;
}

async function isPushed(cwd: string, branch: string): Promise<boolean> {
  return git(cwd, ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`])
    .then(() => true)
    .catch(() => false);
}

async function defaultText(cwd: string, branch: string, fallbackTitle?: string): Promise<PullText> {
  const subject = (await git(cwd, ["log", "-1", "--pretty=%s"]).catch(() => "")).trim();
  const body = (await git(cwd, ["log", "-1", "--pretty=%b"]).catch(() => "")).trim();
  return {
    title: cut(subject || fallbackTitle?.trim() || branch, TITLE_MAX),
    description: cut(body, DESCRIPTION_MAX),
  };
}

/** The pull request a session's branch has open, by its key in the inbox, or the branch while it has none. */
export type SessionPull =
  { open: Pick<InboxPull, "organization" | "repositoryId" | "id"> } | { target: SessionPullTarget };

/** The Azure DevOps repository and branch of a folder; null without either, or while the inbox can't say what is open. */
async function branchOf(cwd: string, inbox: Inbox) {
  if (inbox.state !== "synced" || inbox.offline || inbox.signInRefused) return null;
  const repo = azureRepoOf(await originOf(cwd));
  if (!repo) return null;
  const source = (await git(cwd, ["branch", "--show-current"]).catch(() => "")).trim();
  return source ? { repo, source, pulls: pullsFrom(repo, source, inbox.pulls) } : null;
}

/**
 * Resolves the Azure DevOps pull request target for a local session's working folder, or null when the folder isn't on
 * a pushed non-default Azure DevOps branch with commits of its own, Azure DevOps isn't signed in, or an active pull
 * request is already open.
 */
async function sessionPullTarget(cwd: string, inbox: Inbox, fallbackTitle?: string): Promise<SessionPullTarget | null> {
  const branch = await branchOf(cwd, inbox);
  if (!branch || branch.pulls.length > 0) return null;
  const { repo, source } = branch;
  const target = await defaultTargetOf(cwd);
  if (!target || source === target) return null;
  if (!(await isPushed(cwd, source))) return null;
  const own = `refs/remotes/origin/${target}..refs/remotes/origin/${source}`;
  const commits = Number(await git(cwd, ["rev-list", "--count", own]));
  if (commits === 0) return null;
  const text = await defaultText(cwd, source, fallbackTitle);
  return { ...repo, source, target, commits, ...text };
}

/** What the strip over a session's chat says of its branch's pull request; null for nothing. */
export async function sessionPull(
  devOps: Pick<AzureDevOps, "state" | "pullFrom">,
  cwd: string,
  fallbackTitle?: string,
): Promise<SessionPull | null> {
  const inbox = devOps.state();
  const yours = (await branchOf(cwd, inbox))?.pulls.find((p) => p.group === "yours");
  if (yours) return { open: { organization: yours.organization, repositoryId: yours.repositoryId, id: yours.id } };
  const target = await sessionPullTarget(cwd, inbox, fallbackTitle);
  if (!target) return null;
  // The inbox only has open ones. After a squash merge the branch still has commits its target doesn't.
  const last = await devOps.pullFrom({ ...target, since: 0 });
  if (!last) return { target };
  return last.ended && (await hasMore(cwd, target.source, last.head)) ? { target } : null;
}

/**
 * Whether the pushed branch, as this folder last fetched it, has commits that aren't in the pull request that ended at
 * `ended`. One this folder never fetched was pushed from elsewhere, so the folder is the one behind.
 */
async function hasMore(cwd: string, source: string, ended: string | null): Promise<boolean> {
  if (!ended) return true;
  const known = await git(cwd, ["cat-file", "-e", `${ended}^{commit}`]).then(
    () => true,
    () => false,
  );
  if (!known) return false;
  return Number(await git(cwd, ["rev-list", "--count", `${ended}..refs/remotes/origin/${source}`])) > 0;
}

/**
 * Opens a draft pull request on Azure DevOps from the session's pushed branch, as you.
 * Rejects without sending when the branch isn't eligible or already has an open pull request.
 */
export async function openSessionPull(
  devOps: Pick<AzureDevOps, "state" | "openDraft" | "readPullsNow">,
  cwd: string,
  text: unknown,
): Promise<{ id: number; organization: string; repositoryId: string }> {
  const checked = pullTextOf(text);
  const ready = await sessionPullTarget(cwd, devOps.state());
  if (!ready) {
    throw new Error("Push this branch to an Azure DevOps repository first, or check if it already has an open PR.");
  }
  const { pull, already } = await devOps.openDraft({
    organization: ready.organization,
    project: ready.project,
    repository: ready.repository,
    source: ready.source,
    target: ready.target,
    ...checked,
  });
  void devOps.readPullsNow();
  if (already) {
    throw new Error(`${ready.source} has pull request !${pull.id} on Azure DevOps already, so nothing was sent.`);
  }
  return pull;
}
