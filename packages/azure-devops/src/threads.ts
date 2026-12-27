// Teammates' comment threads on a pull request (plan M3 slice 3, T1), read from Azure DevOps for the review view.
// No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { avatarOf } from "./avatar.js";
import { getJson, type Json, latestIteration, type PullRef, pullUrl } from "./get.js";

/** Azure DevOps's thread states, in its own words. */
export type ThreadStatus = "active" | "pending" | "fixed" | "wontFix" | "closed" | "byDesign" | "unknown";

/**
 * `author` is a name to show; two people can share one, so who wrote it is `authorId`, the id a pull request's author
 * and reviewers have too. None when Azure DevOps names nobody. `avatar` names the author's picture, as a pull request's
 * author's does.
 */
export type ThreadComment = {
  id: number;
  author: string;
  authorId?: string;
  avatar?: string;
  text: string;
  published: string;
};

/** One thread: on a file's line (the new side unless it is on removed lines), on a file, or on the whole PR. */
export type PullThread = {
  id: number;
  status: ThreadStatus;
  /** The file's path from the repository's root, without the leading slash; null for the whole pull request. */
  path: string | null;
  /** The line the thread ends on, or null for a thread on the whole file. */
  line: number | null;
  removed: boolean;
  /** The first line of a thread on several lines of the new side (RX17: a suggested change replaces them all). */
  from?: number;
  comments: ThreadComment[];
  /** The push the thread was written on (plan M3 PC1), or null when Azure DevOps doesn't say. */
  iteration: number | null;
};

const STATUSES = new Set<string>(["active", "pending", "fixed", "wontFix", "closed", "byDesign"]);

const lineOf = (v: unknown) => (isObject(v) && typeof v.line === "number" && v.line > 0 ? v.line : null);

/** A person's comment; system notes ("Anna voted 10") and deleted comments are left out. */
function commentOf(organization: string, c: Json): ThreadComment | null {
  if (c.commentType !== "text" || c.isDeleted === true || typeof c.content !== "string" || typeof c.id !== "number")
    return null;
  const by = isObject(c.author) ? c.author : {};
  const author = typeof by.displayName === "string" ? by.displayName : "Someone";
  const published = typeof c.publishedDate === "string" ? c.publishedDate : "";
  const authorId = typeof by.id === "string" ? { authorId: by.id } : {};
  return { id: c.id, author, ...authorId, ...avatarOf(organization, by), text: c.content, published };
}

/** The push a thread was written on: the later of the two its context compares. */
function iterationOf(t: Json): number | null {
  const pr = isObject(t.pullRequestThreadContext) ? t.pullRequestThreadContext : null;
  const at = pr && isObject(pr.iterationContext) ? pr.iterationContext.secondComparingIteration : null;
  return typeof at === "number" && at > 0 ? at : null;
}

/** A thread's first line, when it covers several of the new side's. */
function fromOf(context: Json | null, right: number | null): { from?: number } {
  const from = context ? lineOf(context.rightFileStart) : null;
  return right !== null && from !== null && from < right ? { from } : {};
}

function threadOf(organization: string, t: Json): PullThread | null {
  if (t.isDeleted === true || typeof t.id !== "number") return null;
  const comments = (Array.isArray(t.comments) ? t.comments.filter(isObject) : [])
    .map((c) => commentOf(organization, c))
    .filter((c) => c !== null);
  if (comments.length === 0) return null;
  const status = typeof t.status === "string" && STATUSES.has(t.status) ? (t.status as ThreadStatus) : "unknown";
  const context = isObject(t.threadContext) ? t.threadContext : null;
  const path = context && typeof context.filePath === "string" ? context.filePath.replace(/^\//, "") : null;
  // Azure DevOps shows a thread under the last line it covers; a thread on removed lines has only the left side.
  const right = context ? lineOf(context.rightFileEnd) : null;
  const left = context ? lineOf(context.leftFileEnd) : null;
  const iteration = iterationOf(t);
  return {
    id: t.id,
    status,
    path,
    line: right ?? left,
    removed: right === null && left !== null,
    ...fromOf(context, right),
    comments,
    iteration,
  };
}

/** The pull request's threads that people wrote, oldest first, as Azure DevOps lists them. */
export async function pullThreads(ref: PullRef, auth: string, fetcher: typeof fetch): Promise<PullThread[]> {
  // A thread keeps the line it was written on, in that push's diff; asked for the latest push against the target, as
  // the review view's diff is, Azure DevOps moves each thread to where its line is now.
  const last = (await latestIteration(ref, auth, fetcher)).id;
  const data = await getJson(
    `${pullUrl(ref)}/threads?$iteration=${last}&$baseIteration=0&api-version=7.1`,
    auth,
    fetcher,
  );
  return (Array.isArray(data.value) ? data.value.filter(isObject) : [])
    .map((t) => threadOf(ref.organization, t))
    .filter((t) => t !== null);
}
