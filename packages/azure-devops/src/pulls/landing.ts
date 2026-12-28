// Where a comment's lines are after a newer push: a review is written on one push and posted on another when someone
// pushed in between, and a line number alone would put it on other code.

import { type Lines, landingOf, type Newer, type PostComment } from "@moonvane/pulls";
import type { PullRef } from "../api/get.js";
import { placedOn, pullDiff } from "./diff.js";
import { commitsAt, pushesOf } from "./iterations.js";
import type { PostReview } from "./post.js";

/**
 * A review's comments, each tied to the push it was written on, and what was pushed since the oldest of those and the
 * one the window shows; null when that is nothing. `repo` is the cache repository for the files' blobs.
 */
export async function placeReview(
  ref: PullRef,
  { comments, read }: Pick<PostReview, "comments" | "read">,
  auth: string,
  fetcher: typeof fetch,
  repo: string,
): Promise<{ comments: PostComment[]; newer: Newer | null }> {
  if (read === undefined && comments.every((c) => c.thread !== undefined)) return { comments, newer: null };
  const pushes = await pushesOf(ref, auth, fetcher);
  const last = pushes.at(-1);
  if (!last) throw new Error(`Pull request ${ref.id} has no iterations yet`);
  const pushAt = (head: string | undefined) => {
    const push = head === undefined ? last : pushes.findLast((p) => p.head === head);
    if (!push) throw new Error("Azure DevOps doesn't list the push you reviewed yet. Try again in a moment");
    return push.id;
  };
  const written = comments.map((c) => (c.thread === undefined ? pushAt(c.head) : last.id));
  const placed = [...comments];
  const landings: (Lines | null)[] = [...comments];
  for (const push of new Set(written)) {
    const its = [...comments.entries()].filter(([i]) => written[i] === push);
    const on = await placedOn(
      ref,
      push,
      its.map(([, c]) => c),
      auth,
      fetcher,
      repo,
    );
    const files = push === last.id ? [] : await pullDiff(ref, { from: push, to: last.id }, auth, fetcher, repo);
    for (const [n, [at, c]] of its.entries()) {
      placed[at] = on[n] ?? c;
      // A removed line is the target branch's, which a push leaves as it is.
      landings[at] = c.removed ? c : landingOf(files, c);
    }
  }
  const since = Math.min(pushAt(read), ...written);
  if (since === last.id) return { comments: placed, newer: null };
  const before = new Set((await commitsAt(ref, since, auth, fetcher)).map((c) => c.id));
  const commits = (await commitsAt(ref, last.id, auth, fetcher)).filter((c) => !before.has(c.id));
  return {
    comments: placed,
    newer: {
      head: last.head,
      by: last.by ?? "Someone",
      commits: commits.map((c) => c.message),
      range: { from: since, to: last.id },
      landings: landings.map(
        (l) => l && { path: l.path, line: l.line, ...(l.end === undefined ? {} : { end: l.end }) },
      ),
    },
  };
}
