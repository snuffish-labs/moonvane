// Teammates' comment threads on a pull request (plan M3 slice 3, T1), read from Azure DevOps for the review view.
// No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import type { PullThread, ThreadComment, ThreadStatus } from "@moonvane/pulls/protocol";
import { avatarOf } from "../api/avatar.js";
import { getJson, type Json, latestIteration, type PullRef, pullUrl } from "../api/get.js";

const STATUSES = new Set<string>(["active", "pending", "fixed", "wontFix", "closed", "byDesign"]);

const lineOf = (v: unknown) => (isObject(v) && typeof v.line === "number" && v.line > 0 ? v.line : null);

/**
 * What a descriptor of a program starts with: a build service, a service of Azure DevOps itself such as the one that
 * reports coverage, or an application in Entra.
 */
const PROGRAM = /^(?:svc|s2s|aadsp)\./;

/** A comment someone wrote, or a program for them; system notes ("Anna voted 10") and deleted comments are left out. */
function commentOf(organization: string, c: Json): ThreadComment | null {
  if (c.commentType !== "text" || c.isDeleted === true || typeof c.content !== "string" || typeof c.id !== "number")
    return null;
  const by = isObject(c.author) ? c.author : {};
  const author = typeof by.displayName === "string" ? by.displayName : "Someone";
  const published = typeof c.publishedDate === "string" ? c.publishedDate : "";
  const authorId = typeof by.id === "string" ? { authorId: by.id } : {};
  const { avatar } = avatarOf(organization, by);
  const descriptor = typeof by.descriptor === "string" ? by.descriptor : (avatar?.split("/")[1] ?? "");
  const bot = PROGRAM.test(descriptor) && { bot: true as const };
  return { id: c.id, author, ...authorId, ...(avatar && { avatar }), ...bot, text: c.content, published };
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

/** Its state. One a program posted on the whole pull request can have none, so there is nothing to resolve. */
function statusOf(status: unknown, path: string | null): ThreadStatus {
  if (typeof status === "string" && STATUSES.has(status)) return status as ThreadStatus;
  return path === null && (status === undefined || status === "unknown") ? "comment" : "unknown";
}

function threadOf(organization: string, t: Json): PullThread | null {
  if (t.isDeleted === true || typeof t.id !== "number") return null;
  const comments = (Array.isArray(t.comments) ? t.comments.filter(isObject) : [])
    .map((c) => commentOf(organization, c))
    .filter((c) => c !== null);
  if (comments.length === 0) return null;
  const context = isObject(t.threadContext) ? t.threadContext : null;
  const path = context && typeof context.filePath === "string" ? context.filePath.replace(/^\//, "") : null;
  // Azure DevOps shows a thread under the last line it covers; a thread on removed lines has only the left side.
  const right = context ? lineOf(context.rightFileEnd) : null;
  const left = context ? lineOf(context.leftFileEnd) : null;
  const iteration = iterationOf(t);
  return {
    id: t.id,
    status: statusOf(t.status, path),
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
