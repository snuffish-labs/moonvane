// Opening a draft pull request, on GitHub or in Azure DevOps, from the pushed branch of a session you started yourself.
// Nothing here sends until the user confirms in the Open PR sheet.

import { git } from "@moonvane/core/diff";
import { isObject } from "@moonvane/core/json-file";
import { NoDrafts } from "@moonvane/github";
import { numberOfKey, type PullKey } from "@moonvane/pulls";
import { mostOn, type PullText } from "../../shared/cloud-pull-text.js";
import { HOSTS, type LandingHost, type OpenPull } from "../../shared/landing.js";
import { pullTextOf } from "../cloud/cloud-pull-open.js";
import { addressIn } from "../coordinator/landing-order.js";
import type { LandingPulls } from "../coordinator/landing-pulls.js";

/** A session's pushed branch that can open a draft pull request. */
export type SessionPullTarget = {
  host: LandingHost;
  /** What the sheet calls the repository. */
  repository: string;
  source: string;
  target: string;
  /** How many commits the pushed branch has that the target doesn't, as of the last fetch or push. */
  commits: number;
  /** Pre-filled title for the sheet (editable before sending). */
  title: string;
  /** Pre-filled description for the sheet (editable before sending). */
  description: string;
  /** The repository on GitHub, `owner/name`, while you don't track it. */
  untracked?: string;
};

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

/** The branch `origin` has as its main one; null when this folder can't tell. */
export async function defaultTargetOf(cwd: string): Promise<string | null> {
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

async function defaultText(cwd: string, branch: string, host: LandingHost, fallbackTitle?: string): Promise<PullText> {
  const most = mostOn(host);
  const subject = (await git(cwd, ["log", "-1", "--pretty=%s"]).catch(() => "")).trim();
  const body = (await git(cwd, ["log", "-1", "--pretty=%b"]).catch(() => "")).trim();
  return {
    title: cut(subject || fallbackTitle?.trim() || branch, most.title),
    description: cut(body, most.description),
  };
}

/** The pull request a session's branch has open, or the branch while it has none. */
export type SessionPull = { open: OpenPull } | { target: SessionPullTarget };

/** What came of the press: the pull request that opened, or why no draft may be opened in this repository. */
export type SessionPullOpened = { pull: PullKey } | { noDrafts: string };

/** The branch a folder is on and where `origin` is; null without a branch, or where your sign-in can open none. */
async function branchOf(cwd: string, pulls: LandingPulls) {
  const to = await addressIn(cwd).catch(() => null);
  const host = pulls.hostOf(to);
  if (to === null || host === null || !pulls.canOpen(to)) return null;
  const source = (await git(cwd, ["branch", "--show-current"]).catch(() => "")).trim();
  return source ? { to, host, source } : null;
}

/** Null when the folder isn't on a pushed branch, other than the default one, that has commits of its own. */
async function sessionPullTarget(
  cwd: string,
  { to, host, source }: NonNullable<Awaited<ReturnType<typeof branchOf>>>,
  pulls: LandingPulls,
  fallbackTitle?: string,
): Promise<SessionPullTarget | null> {
  const target = await defaultTargetOf(cwd);
  if (!target || source === target) return null;
  if (!(await isPushed(cwd, source))) return null;
  const own = `refs/remotes/origin/${target}..refs/remotes/origin/${source}`;
  const commits = Number(await git(cwd, ["rev-list", "--count", own]));
  if (commits === 0) return null;
  const text = await defaultText(cwd, source, host, fallbackTitle);
  const untracked = pulls.untracked(to);
  const repository = pulls.nameOf(to);
  return { host, repository, source, target, commits, ...text, ...(untracked !== null && { untracked }) };
}

/** What the strip over a session's chat says of its branch's pull request; null for nothing. */
export async function sessionPull(
  pulls: LandingPulls,
  cwd: string,
  fallbackTitle?: string,
): Promise<SessionPull | null> {
  const branch = await branchOf(cwd, pulls);
  if (!branch) return null;
  const yours = pulls.listed(branch);
  if (yours) return { open: { key: yours.key, draft: yours.draft } };
  const target = await sessionPullTarget(cwd, branch, pulls, fallbackTitle);
  if (!target) return null;
  // The lists only have open ones. After a squash merge the branch still has commits its target doesn't.
  const last = await pulls.last(branch);
  if (!last) return { target };
  if (last.ended) return (await hasMore(cwd, target.source, last.head)) ? { target } : null;
  // The next sync brings one opened since the last, but never that of a repository you don't track.
  if (!last.key) return null;
  const { key, draft, repository } = last;
  const untracked = pulls.untracked(`https://github.com/${repository}`);
  if (untracked !== null) return { open: { key, draft, untracked } };
  // One from your fork is in the list of the repository it goes to, and is yours, as the branch is.
  return repository?.toLowerCase() === target.repository.toLowerCase() ? null : { open: { key, draft } };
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
 * Opens a draft pull request from the session's pushed branch, as you; ready for review only when `text` says so, which
 * the sheet has it do once it was told that the repository allows no drafts.
 * Rejects without sending when the branch isn't eligible or already has an open pull request.
 */
export async function openSessionPull(pulls: LandingPulls, cwd: string, text: unknown): Promise<SessionPullOpened> {
  const branch = await branchOf(cwd, pulls);
  const checked = branch && pullTextOf(text, branch.host);
  const target = branch && (await sessionPullTarget(cwd, branch, pulls));
  if (!checked || !target)
    throw new Error("Push this branch to a repository on GitHub or in Azure DevOps that you are signed in to first.");
  // The host refuses only a second one into the same branch, and each branch gets one.
  const last = await pulls.last(branch);
  if (last && !last.ended)
    throw new Error(`${target.source} has an open pull request ${HOSTS[target.host].on} already, so nothing was sent.`);
  const between = { to: branch.to, source: target.source, target: target.target };
  const ready = isObject(text) && text.ready === true;
  try {
    const { pull, already } = await pulls.open(between, { ...checked, ...(ready && { ready }) });
    if (already)
      throw new Error(
        `${target.source} has pull request ${numberOfKey(pull)} ${HOSTS[target.host].on} already, so nothing was sent.`,
      );
    return { pull };
  } catch (err) {
    if (err instanceof NoDrafts) return { noDrafts: err.message };
    throw err;
  }
}
