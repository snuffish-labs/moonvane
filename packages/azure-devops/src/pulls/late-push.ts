// What someone else pushed to your own pull request after it was approved (issue 1859). Azure DevOps leaves the votes
// standing unless a policy resets them, and says only in the notes when each was cast.

import type { Pull } from "@moonvane/pulls/protocol";
import type { Json, PullRef } from "../api/get.js";
import { commitsAt, pushesOf } from "./iterations.js";
import { lastVotes } from "./voted-on.js";

type Push = Awaited<ReturnType<typeof pushesOf>>[number];

/** NaN when Azure DevOps doesn't say. */
const timeOf = (push: Push) => Date.parse(push.at ?? "");

/** A team's vote is cast by one of its members, who is a reviewer too. */
const isTeam = (name: string) => name.startsWith("[");

/** When the last of `approvers` approved, and whether the notes have a time for each of them. */
function approvedAt(approvers: Pull["reviewers"], threads: Json[]): { at: number; all: boolean } {
  const votes = lastVotes(threads);
  const people = approvers.filter((r) => !isTeam(r.name));
  const cast = people.flatMap((r) => {
    const last = votes.get(r.id);
    return last && last.vote > 0 ? [last.at] : [];
  });
  return { at: Math.max(...cast), all: cast.length > 0 && cast.length === people.length };
}

/** What others pushed after the approval, for `Pull`; nothing when all of it is approved, or yours. */
export async function latePush(
  pull: PullRef & Pick<Pull, "me" | "author" | "reviewers">,
  threads: Json[],
  auth: string,
  fetcher: typeof fetch,
): Promise<Pick<Pull, "late">> {
  const approvers = pull.reviewers.filter((r) => r.vote > 0 && r.id !== pull.me);
  if (pull.author.id !== pull.me || approvers.length === 0) return {};
  try {
    const pushes = await pushesOf(pull, auth, fetcher);
    const approved = approvedAt(approvers, threads);
    // The first push made the pull request, so it was there to approve. A push without a time may have come after.
    const late = pushes.slice(1).filter((p) => p.byId !== pull.me && !(timeOf(p) <= approved.at));
    const last = late.at(-1);
    if (!last) return {};
    if (!approved.all) throw new Error("Azure DevOps doesn't say when everyone approved it");
    if (late.some((p) => p.head === "" || p.byId === null || p.by === null || Number.isNaN(timeOf(p))))
      throw new Error("Azure DevOps doesn't say who pushed to it, and when");
    const on = pushes.findLast((p) => timeOf(p) <= approved.at) ?? pushes[0];
    const commits = [];
    for (const p of late) {
      const before = pushes[pushes.indexOf(p) - 1];
      const had = new Set(before && (await commitsAt(pull, before.id, auth, fetcher)).map((c) => c.id));
      commits.push(...(await commitsAt(pull, p.id, auth, fetcher)).filter((c) => !had.has(c.id)));
    }
    return {
      late: {
        by: [...new Set(late.flatMap((p) => p.by ?? []))],
        pushed: true,
        since: on?.head || null,
        head: last.head,
        commits: commits.length,
        subject: commits[0]?.message || null,
        at: last.at,
      },
    };
  } catch (err) {
    return { late: { error: err instanceof Error ? err.message : String(err) } };
  }
}
