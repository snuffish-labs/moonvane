// What the window may import of GitHub (plan GH2): the account, the repositories you can track, and how reading goes.

/** Who the GitHub CLI is signed in as. `id` stays the same when they rename themselves. */
export type GitHubAccount = { id: number; login: string; name: string };

/** A repository you can reach. `id` stays the same when it is renamed or moved; `pushed` is an ISO time. */
export type Repository = { id: string; name: string; pushed: string };

/** `hidden`: some organizations ask for their own sign-in first, so theirs aren't in the list. */
export type Repositories = { repositories: Repository[]; hidden: boolean };
