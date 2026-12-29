// The checks of your own pull request as its Checks tab lists them (board F-Author-checks): each policy with the failed
// build behind it, and what a policy on votes waits for.

import type { ExplainedBuild, InboxPull, Policy, Reviewer } from "@moonvane/azure-devops/protocol";
import { onGitHub } from "./host.js";

/** A policy, with the failed build it asks for when MoonVane has read that. */
export type Check = { policy: Policy; build: ExplainedBuild | null };

const isStop = ({ blocking, state }: Policy) => blocking && state !== "passed";

/** What stops the merge comes first, then the optional ones that haven't passed; of each, the failed ones first. */
const rank = (p: Policy) => (p.state === "passed" ? 4 : (isStop(p) ? 0 : 2) + (p.state === "failed" ? 0 : 1));

/** Whether the build ran for the pull request. One on GitHub has its repository's full name as its organization. */
function ranFor(b: ExplainedBuild, { organization, repository, repositoryId, id, ...pull }: InboxPull): boolean {
  const its = onGitHub({ ...pull, repositoryId }) ? `${organization}/${repository}` : organization;
  return b.organization === its && b.repositoryId === repositoryId && b.pull === id;
}

/** Whether the build is the one the policy goes by, and its log, where it has one, is of the policy's own job. */
function isOf({ id, pipeline, elsewhere, step }: ExplainedBuild, { name, build, job }: Policy): boolean {
  // GitHub gives a check of another service no run, only its name.
  if (elsewhere) return build === undefined && pipeline === name;
  if (id !== build) return false;
  return job === undefined || !step || !("page" in step) || step.page.split("#")[0] === `/job/${job}`;
}

/** The policies in the order the tab lists them. `builds`: every failed build read, of any pull request. */
export function checksOf(pull: InboxPull, builds: readonly ExplainedBuild[]): Check[] {
  if ("error" in pull.checks) return [];
  const mine = builds.filter((b) => ranFor(b, pull));
  // The very build the policy goes by: an older one, or one of the branch alone, failed for its own reasons.
  const buildOf = (policy: Policy) => (policy.state === "failed" ? mine.find((b) => isOf(b, policy)) : undefined);
  return pull.checks.list
    .toSorted((a, b) => rank(a) - rank(b))
    .map((policy) => ({ policy, build: buildOf(policy) ?? null }));
}

/**
 * The tab's headline: how many checks stop the merge. `saysMust`: whether the host says which checks must pass; GitHub
 * doesn't, so a failed one there may stop it.
 */
export function stopsLine(checks: readonly Check[], saysMust = true): string {
  const n = checks.filter((c) => isStop(c.policy)).length;
  const failed = saysMust ? 0 : checks.filter(({ policy: p }) => !p.blocking && p.state === "failed").length;
  if (failed > 0) {
    const also = failed === 1 ? "1 check failed" : `${failed} checks failed`;
    return n === 0 ? also : `${stopsLine(checks)}, and ${also}`;
  }
  if (n === 0) return "No check stops the merge";
  return n === 1 ? "1 check stops the merge" : `${n} checks stop the merge`;
}

const names = new Intl.ListFormat("en");

/** Whose vote is missing or against: "Jonas B. waits for you, and Anna L. has not voted yet." `gave`: the host's word. */
export function votesLine(reviewers: readonly Reviewer[], gave: "voted" | "reviewed" = "voted"): string {
  const asked = reviewers.filter((r) => !r.declined);
  if (asked.length === 0) return "No one is asked to review yet.";
  const say = (vote: Reviewer["vote"], one: string, more: string) => {
    const by = asked.filter((r) => r.vote === vote).map((r) => r.name);
    return by.length === 0 ? [] : [`${names.format(by)} ${by.length === 1 ? one : more}`];
  };
  const said = [
    ...say(-10, "rejected it", "rejected it"),
    ...say(-5, "waits for you", "wait for you"),
    ...say(0, `has not ${gave} yet`, `have not ${gave} yet`),
  ];
  const last = said.pop();
  if (last === undefined) return "Everyone asked has approved, and it needs more approvals.";
  return `${said.length === 0 ? "" : `${said.join(", ")}, and `}${last}.`;
}
