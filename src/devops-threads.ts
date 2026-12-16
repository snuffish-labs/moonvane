// Teammates' comment threads on a pull request (plan M3 slice 3, T1), read from Azure DevOps for the review view.
// No Electron import: main passes `fetch` in.

import type { Pull } from "@kladler/azure-devops/protocol";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** Azure DevOps's thread states, in its own words. */
export type ThreadStatus = "active" | "pending" | "fixed" | "wontFix" | "closed" | "byDesign" | "unknown";

export type ThreadComment = { id: number; author: string; text: string; published: string };

/** One thread: on a file's line (the new side unless it is on removed lines), on a file, or on the whole PR. */
export type PullThread = {
  id: number;
  status: ThreadStatus;
  /** The file's path from the repository's root, without the leading slash; null for the whole pull request. */
  path: string | null;
  /** The line the thread ends on, or null for a thread on the whole file. */
  line: number | null;
  removed: boolean;
  comments: ThreadComment[];
};

const TIMEOUT_MS = 60_000;
const STATUSES = new Set<string>(["active", "pending", "fixed", "wontFix", "closed", "byDesign"]);

async function getJson(url: string, auth: string, fetcher: typeof fetch): Promise<Json> {
  const res = await fetcher(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // A bad token gets 203 and Azure DevOps's sign-in page, not 401.
  if (res.status === 401 || res.status === 203) throw new Error("Azure DevOps refused the sign-in");
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
  const data: unknown = await res.json();
  if (!isObject(data)) throw new Error(`Azure DevOps sent no object for ${new URL(url).pathname}`);
  return data;
}

const lineOf = (v: unknown) => (isObject(v) && typeof v.line === "number" && v.line > 0 ? v.line : null);

/** A person's comment; system notes ("Anna voted 10") and deleted comments are left out. */
function commentOf(c: Json): ThreadComment | null {
  if (c.commentType !== "text" || c.isDeleted === true || typeof c.content !== "string" || typeof c.id !== "number")
    return null;
  const author = isObject(c.author) && typeof c.author.displayName === "string" ? c.author.displayName : "Someone";
  const published = typeof c.publishedDate === "string" ? c.publishedDate : "";
  return { id: c.id, author, text: c.content, published };
}

function threadOf(t: Json): PullThread | null {
  if (t.isDeleted === true || typeof t.id !== "number") return null;
  const comments = (Array.isArray(t.comments) ? t.comments.filter(isObject) : [])
    .map(commentOf)
    .filter((c) => c !== null);
  if (comments.length === 0) return null;
  const status = typeof t.status === "string" && STATUSES.has(t.status) ? (t.status as ThreadStatus) : "unknown";
  const context = isObject(t.threadContext) ? t.threadContext : null;
  const path = context && typeof context.filePath === "string" ? context.filePath.replace(/^\//, "") : null;
  // Azure DevOps shows a thread under the last line it covers; a thread on removed lines has only the left side.
  const right = context ? lineOf(context.rightFileEnd) : null;
  const left = context ? lineOf(context.leftFileEnd) : null;
  return { id: t.id, status, path, line: right ?? left, removed: right === null && left !== null, comments };
}

/** The pull request's threads that people wrote, oldest first, as Azure DevOps lists them. */
export async function pullThreads(
  ref: Pick<Pull, "organization" | "projectId" | "repositoryId" | "id">,
  auth: string,
  fetcher: typeof fetch,
): Promise<PullThread[]> {
  const at = (s: string) => encodeURIComponent(s);
  const pullUrl = `https://dev.azure.com/${at(ref.organization)}/${at(ref.projectId)}/_apis/git/repositories/${at(ref.repositoryId)}/pullRequests/${ref.id}`;
  // A thread keeps the line it was written on, in that push's diff; asked for the latest push against the target, as
  // the review view's diff is, Azure DevOps moves each thread to where its line is now.
  const iterations = await getJson(`${pullUrl}/iterations?api-version=7.1`, auth, fetcher);
  const last = (Array.isArray(iterations.value) ? iterations.value.filter(isObject) : []).at(-1)?.id;
  if (typeof last !== "number") throw new Error(`Pull request ${ref.id} has no iterations yet`);
  const data = await getJson(`${pullUrl}/threads?$iteration=${last}&$baseIteration=0&api-version=7.1`, auth, fetcher);
  return (Array.isArray(data.value) ? data.value.filter(isObject) : []).map(threadOf).filter((t) => t !== null);
}
