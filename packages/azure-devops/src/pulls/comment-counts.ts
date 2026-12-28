// How many comment threads are open on each pull request, and how many of yours were answered, for the inbox's rows
// (plan PL11), which push your vote was on, and what was pushed to your own since it was approved. A new comment changes nothing in Azure DevOps' list of pull requests,
// and the threads carry no ETag, so each sync reads every pull request's threads: one request each, and one more for
// those you voted on. One of yours that is approved takes one more too, and two for each such push.

import { isObject } from "@moonvane/core/json-file";
import { getJson, type Json, pullUrl } from "../api/get.js";
import type { Pull, PullComments, SyncedPull } from "../protocol.js";
import { latePush } from "./late-push.js";
import { votedOn } from "./voted-on.js";

/**
 * Pull requests read at once. Sixty took 10 s one by one and 2 s six at a time (2026-12-22), and Azure DevOps slows
 * down a sign-in that asks for much more.
 */
const AT_ONCE = 6;

type Asked = Pick<Pull, "organization" | "projectId" | "repositoryId" | "id" | "me" | "author" | "head" | "reviewers">;

/** What a pull request's threads say of it. */
type Said = Pick<SyncedPull, "comments" | "votedOn" | "late">;

/** The states that settle a thread; one Azure DevOps gives none is neither open nor settled. */
const SETTLED = new Set<unknown>(["fixed", "wontFix", "closed", "byDesign"]);

const writerOf = (comment: Json | undefined) => (isObject(comment?.author) ? comment.author.id : undefined);

/**
 * A thread people wrote in: who started it, also when that comment was deleted since, and who spoke last. Null for a
 * deleted one, and for one with only Azure DevOps' own notes left.
 */
function threadOf(thread: Json) {
  if (thread.isDeleted === true || !Array.isArray(thread.comments)) return null;
  const said = thread.comments.filter(isObject).filter((c) => c.commentType === "text");
  const last = said.findLast((c) => c.isDeleted !== true);
  if (!last) return null;
  const { status } = thread;
  return {
    startedBy: writerOf(said[0]),
    lastBy: writerOf(last),
    open: status === "active" || status === "pending",
    settled: SETTLED.has(status),
    lastWords: last.content,
  };
}

/** A pull request's counts from its threads. */
export function commentCounts(threads: Json[], { me, author }: Pick<Pull, "me" | "author">): PullComments {
  const said = threads.map(threadOf).filter((t) => t !== null);
  const yours = said.filter((t) => t.startedBy === me);
  const left = yours.filter((t) => !t.settled && t.lastBy === me);
  const words = left[0]?.lastWords;
  // On your own pull request, a thread you started is a note to the reviewers, as the author view leaves it out.
  const toYou = author.id === me ? said.filter((t) => t.startedBy !== me) : said;
  return {
    open: toYou.filter((t) => t.open).length,
    yours: {
      answered: yours.length - left.length,
      all: yours.length,
      ...(typeof words === "string" && { unanswered: words }),
    },
  };
}

async function saidOf(pull: Asked, auth: string, get: typeof fetch): Promise<Said> {
  try {
    const { value } = await getJson(`${pullUrl(pull)}/threads?api-version=7.1`, auth, get);
    if (!Array.isArray(value)) throw new Error(`Azure DevOps sent no threads for pull request ${pull.id}`);
    const threads = value.filter(isObject);
    return {
      comments: commentCounts(threads, pull),
      ...(await votedOn(pull, threads, auth, get)),
      ...(await latePush(pull, threads, auth, get)),
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return { comments: { error }, votedOn: { error } };
  }
}

/** Each pull request with its counts, in the order given; one that can't be read says why, so the others still come. */
export async function withComments<P extends Asked>(pulls: P[], auth: string, get: typeof fetch) {
  const counted: (P & Said)[] = [];
  const left = pulls.entries();
  const reader = async () => {
    for (const [i, pull] of left) counted[i] = { ...pull, ...(await saidOf(pull, auth, get)) };
  };
  await Promise.all(Array.from({ length: AT_ONCE }, reader));
  return counted;
}
