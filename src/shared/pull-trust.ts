// What the settings of your own pull requests are remembered under: each is in a folder of its own, so their repository
// stands for them all.

const FIRST = "pull-requests/";

/** Beside the folders in `trustedFolders`, which all start at the root. The id keeps two of one name apart. */
export const pullTrustKey = (pull: { organization: string; repositoryId: string; repository: string }) =>
  `${FIRST}${pull.organization}/${pull.repositoryId}/${pull.repository}`;

/**
 * What is kept for a repository once `fingerprint` is trusted in one of its pull requests or worktrees: they can have
 * other settings than the rest, so it holds each one you trusted.
 */
export const trustedAlso = (kept: string | undefined, fingerprint: string) =>
  [...new Set([...(kept?.split(" ") ?? []), fingerprint])].join(" ");

/** What Settings calls a remembered folder: itself, or whose pull requests it stands for. */
export function trustedName(key: string): string {
  if (!key.startsWith(FIRST)) return key;
  const [organization, , ...repository] = key.slice(FIRST.length).split("/");
  return `Your pull requests in ${repository.join("/")} (${organization})`;
}
