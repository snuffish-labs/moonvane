// Posting a review of a teammate's pull request to Azure DevOps (plan M3, slice 3): each draft comment as a thread on
// its line, then the vote. The only module that writes to Azure DevOps; nothing calls it but the user's Post. No
// Electron import: main passes `fetch` in.

import type { Pull } from "@kladler/azure-devops/protocol";

/** The votes Post offers, as Azure DevOps numbers them. None is picked for the user. */
export const VOTES = { approve: 10, suggestions: 5, wait: -5, reject: -10 } as const;
export type Vote = keyof typeof VOTES;

/**
 * A draft comment on one line: the new side's number, or the old side's for a removed line. With `thread`, it is a
 * reply in that teammate's thread instead (T3b), and its path and line only say where the thread is.
 */
export type PostComment = { path: string; line: number; removed: boolean; text: string; thread?: number };

/** What finds a pull request in Azure DevOps. */
export type PostRef = Pick<Pull, "organization" | "projectId" | "repositoryId" | "id">;

/**
 * A post that stopped partway: the first `posted` comments are in Azure DevOps and the ones after the next are not.
 * `unsure`: Azure DevOps never answered the request that stopped it, so that comment (or the vote) may be there too.
 */
export class PostError extends Error {
  constructor(
    message: string,
    readonly posted: number,
    readonly unsure: boolean,
  ) {
    super(message);
  }
}

/** Azure DevOps answered and refused: what was asked didn't happen. */
class Refused extends Error {}

const TIMEOUT_MS = 60_000;
/** Azure DevOps' thread status for a new comment that wants an answer. */
const ACTIVE = 1;

async function send(url: string, method: "POST" | "PUT", body: unknown, auth: string, fetcher: typeof fetch) {
  // No answer (a timeout, a dropped connection) leaves it unknown whether the write happened.
  const res = await fetcher(url, {
    method,
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 203) throw new Refused("Azure DevOps refused the sign-in");
  if (!res.ok) throw new Refused(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
}

/** A new thread on the comment's line; a removed line is on the left (old) side. */
function threadOf(c: PostComment) {
  const at = { line: c.line, offset: 1 };
  const side = c.removed ? { leftFileStart: at, leftFileEnd: at } : { rightFileStart: at, rightFileEnd: at };
  return {
    comments: [{ parentCommentId: 0, content: c.text.trim(), commentType: 1 }],
    status: ACTIVE,
    threadContext: { filePath: `/${c.path}`, ...side },
  };
}

/**
 * A reply in an existing thread, at the thread's own level (parent 0) rather than under its first comment, which may
 * have been deleted.
 */
const replyOf = (c: PostComment) => ({ parentCommentId: 0, content: c.text.trim(), commentType: 1 });

/**
 * Posts `comments` in order (a reply into its thread, the rest as new threads), then `vote` as `reviewerId` (the signed-in user's Azure DevOps id). Throws `PostError`
 * with how many comments surely went out if one fails, so the caller keeps only the rest as drafts; when Azure DevOps
 * didn't answer, it says so, since the next one may be there too.
 */
export async function postReview(
  ref: PostRef,
  reviewerId: string,
  comments: readonly PostComment[],
  vote: Vote,
  auth: string,
  fetcher: typeof fetch,
): Promise<void> {
  const at = (s: string) => encodeURIComponent(s);
  const pullUrl = `https://dev.azure.com/${at(ref.organization)}/${at(ref.projectId)}/_apis/git/repositories/${at(ref.repositoryId)}/pullRequests/${ref.id}`;
  let posted = 0;
  try {
    for (const c of comments) {
      if (c.thread === undefined) await send(`${pullUrl}/threads?api-version=7.1`, "POST", threadOf(c), auth, fetcher);
      else await send(`${pullUrl}/threads/${c.thread}/comments?api-version=7.1`, "POST", replyOf(c), auth, fetcher);
      posted++;
    }
    await send(`${pullUrl}/reviewers/${at(reviewerId)}?api-version=7.1`, "PUT", { vote: VOTES[vote] }, auth, fetcher);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    const unsure = !(err instanceof Refused);
    const next = posted < comments.length ? `comment ${posted + 1} of ${comments.length}` : "the vote";
    const what = unsure
      ? `Azure DevOps didn't answer, so ${next} may have been posted. Check the pull request before posting again`
      : posted < comments.length
        ? `${comments.length - posted} of ${comments.length} comments and the vote weren't posted`
        : "the vote wasn't posted";
    throw new PostError(`${why}: ${what}.`, posted, unsure);
  }
}

/** How a Post went, for the window: how many comments are in Azure DevOps, and why it stopped if it did. */
export type PostOutcome = { posted: number; error: string | null; unsure: boolean };

const isVote = (v: unknown): v is Vote => typeof v === "string" && Object.hasOwn(VOTES, v);

/** The window's Post, checked where it enters main: the comments to post and the vote. Throws on anything else. */
export function postOf(value: unknown): { comments: PostComment[]; vote: Vote } {
  const { comments, vote } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (!isVote(vote)) throw new Error(`A vote is one of ${Object.keys(VOTES).join(", ")}`);
  if (!Array.isArray(comments)) throw new Error("Post needs its comments as a list");
  return {
    vote,
    comments: comments.map(commentOf),
  };
}

/** One comment to post, checked: a reply needs its thread and text; a new thread needs its file, line and side too. */
function commentOf(c: unknown): PostComment {
  const { path, line, removed, text, thread } = (typeof c === "object" && c !== null ? c : {}) as Record<
    string,
    unknown
  >;
  const said = typeof text === "string" && text.trim() !== "";
  const where = typeof path === "string" && Number.isInteger(line) && typeof removed === "boolean";
  if (thread !== undefined) {
    if (!(said && where && Number.isInteger(thread) && (thread as number) > 0))
      throw new Error("A reply to post needs its thread and text");
    return {
      path: path as string,
      line: line as number,
      removed: removed as boolean,
      text: text as string,
      thread: thread as number,
    };
  }
  if (!(said && where && path !== "" && (line as number) > 0))
    throw new Error("A comment to post needs its file, line, side and text");
  return { path: path as string, line: line as number, removed: removed as boolean, text: text as string };
}
