// What the settings of your own pull requests are remembered under: each is in a folder of its own, so their repository
// stands for them all. A worktree MoonVane made goes
// by its repository as well.

import { worktreesOf } from "@moonvane/core/protocol";

const FIRST = "pull-requests/";
const TREES = worktreesOf("");

/** The repository's folder when `key` is what the card of a worktree of it remembered; `key` itself for any other. */
export const repositoryOfTrust = (key: string) => (key.startsWith(TREES) ? key.slice(TREES.length) : key);

/** Beside the folders in `trustedFolders`, which all start at the root. The id keeps two of one name apart. */
export const pullTrustKey = (pull: { organization: string; repositoryId: string; repository: string }) =>
  `${FIRST}${pull.organization}/${pull.repositoryId}/${pull.repository}`;

/**
 * What is kept for `key` once `fingerprint` is trusted there too. Two pull requests can have other settings, so theirs
 * holds each one you trusted; a folder has only the settings it has now.
 */
export const trustedAlso = (key: string, kept: string | undefined, fingerprint: string) =>
  key.startsWith(FIRST) && kept ? [...new Set([...kept.split(" "), fingerprint])].join(" ") : fingerprint;

/** What Settings calls a remembered folder: itself, or whose pull requests it stands for. */
export function trustedName(key: string): string {
  if (key.startsWith(TREES)) return `${repositoryOfTrust(key)} and its worktrees`;
  if (!key.startsWith(FIRST)) return key;
  const [organization, , ...repository] = key.slice(FIRST.length).split("/");
  return `Your pull requests in ${repository.join("/")} (${organization})`;
}
