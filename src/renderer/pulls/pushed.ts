import type { PullIteration, PushRange } from "@moonvane/azure-devops/protocol";

/** What was pushed since you last looked at the pull request. */
export type Pushed = { range: PushRange; title: string; paths: ReadonlySet<string> };

/** "Anna L. pushed 2 commits since you looked", or without a name when several people pushed. */
function titleOf(since: PullIteration[]): string {
  const commits = since.reduce((n, p) => n + p.commits.length, 0);
  const what = commits === 1 ? "1 commit" : `${commits} commits`;
  const authors = new Set(since.map((p) => p.author));
  const [author] = authors;
  return `${authors.size === 1 ? `${author} pushed ${what}` : `${what} pushed`} since you looked`;
}

/**
 * The pushes after the one you last saw: the one your vote was on, or the one at `opened`, the head the review first
 * opened at in this window. Null when you have seen the latest, or MoonVane doesn't know what you saw.
 */
export function pushedSince(pushes: PullIteration[], opened: string | null): Pushed | null {
  const last = pushes.at(-1)?.id ?? 0;
  const openedAt = pushes.find((p) => p.head === opened)?.id ?? 0;
  const from = Math.max(pushes.find((p) => p.reviewed)?.id ?? 0, openedAt === last ? 0 : openedAt);
  if (from === 0 || from === last) return null;
  const since = pushes.filter((p) => p.id > from);
  return { range: { from, to: last }, title: titleOf(since), paths: new Set(since.flatMap((p) => p.paths)) };
}
