// Settings › Accounts' Per-repo opt out: Azure DevOps repositories Claude must never read. No Electron import.

import type { Pull } from "./protocol.js";

/** A repository as the opt out names it: "organization/repository id" and the name the inbox shows for it. */
export type InboxRepo = { key: string; name: string };

type InRepo = Pick<Pull, "organization" | "repositoryId">;

/** What a pull request or a failed build says of its repository. */
export type NamedRepo = InRepo & Pick<Pull, "project" | "repository">;

const keyOf = (p: InRepo) => `${p.organization}/${p.repositoryId}`;

/** The repositories of the inbox's pull requests and your failed builds, by name, each once. */
export function inboxRepos(from: readonly NamedRepo[]): InboxRepo[] {
  const names = new Map(from.map((p) => [keyOf(p), `${p.organization} / ${p.project} / ${p.repository}`]));
  return [...names].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** The pull requests Claude may read: those outside the opted-out repositories. */
export function readable<P extends InRepo>(pulls: readonly P[], neverRead: Record<string, string>): P[] {
  return pulls.filter((p) => !(keyOf(p) in neverRead));
}

/** Settings' change to opt `key` out, refused unless it is one of the repositories read `from`. */
export function neverReadChange(
  key: unknown,
  from: readonly NamedRepo[],
  neverRead: Record<string, string>,
): { neverRead: Record<string, string> } {
  const repo = inboxRepos(from).find((r) => r.key === key);
  if (!repo)
    throw new Error(`${String(key)} is not a repository of your pull requests, failed builds or opened work items`);
  return { neverRead: { ...neverRead, [repo.key]: repo.name } };
}
