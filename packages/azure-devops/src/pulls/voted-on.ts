// Which push your last vote on a pull request was on. The list of pull requests carries only the vote, so this takes its
// time from the note Azure DevOps leaves in the threads for each vote, and the push that was the latest then.

import { isObject } from "@moonvane/core/json-file";
import type { SyncedPull } from "@moonvane/pulls/protocol";
import type { Json, PullRef } from "../api/get.js";
import { pushesOf } from "./iterations.js";

const property = (thread: Json, name: string): unknown => {
  const value = isObject(thread.properties) ? thread.properties[name] : undefined;
  return isObject(value) ? value.$value : undefined;
};

/**
 * Each person's last vote by the notes, by their id, and when. A reset at a push isn't theirs: its note has another type,
 * and another author. A 0 is a vote they took back.
 */
export function lastVotes(threads: Json[]): ReadonlyMap<unknown, { vote: number; at: number }> {
  const votes = threads.flatMap((t) => {
    const [note] = Array.isArray(t.comments) ? t.comments.filter(isObject) : [];
    if (property(t, "CodeReviewThreadType") !== "VoteUpdate") return [];
    const by = isObject(note?.author) ? note.author.id : undefined;
    const vote = Number(property(t, "CodeReviewVoteResult"));
    const at = Date.parse(String(t.publishedDate));
    return Number.isNaN(vote) || Number.isNaN(at) ? [] : [{ by, vote, at }];
  });
  return new Map(votes.toSorted((a, b) => a.at - b.at).map((v) => [v.by, v]));
}

/** The commit your last vote was on, for `SyncedPull`; nothing when the threads have no vote of yours. */
export async function votedOn(
  pull: PullRef & Pick<SyncedPull, "me" | "head">,
  threads: Json[],
  auth: string,
  fetcher: typeof fetch,
): Promise<Pick<SyncedPull, "votedOn">> {
  const last = lastVotes(threads).get(pull.me);
  if (!last) return {};
  if (last.vote === 0) return { votedOn: null };
  try {
    const pushes = await pushesOf(pull, auth, fetcher);
    const on = pushes.findLast((p) => p.at !== null && Date.parse(p.at) <= last.at);
    if (!on?.head) return {};
    // The list can lag behind the pushes: with none after your vote, it was on what the list has now.
    return { votedOn: on === pushes.at(-1) ? (pull.head ?? on.head) : on.head };
  } catch (err) {
    return { votedOn: { error: err instanceof Error ? err.message : String(err) } };
  }
}
