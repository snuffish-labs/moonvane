// Posting a review of a teammate's pull request to Azure DevOps (plan M3, slice 3): each draft comment as a thread on
// its line, then the vote. The only module that writes to Azure DevOps; nothing calls it but the user's Post. No
// Electron import: main passes `fetch` in.

import type { Pull } from "@kladler/azure-devops/protocol";

/** The votes Post offers, as Azure DevOps numbers them. None is picked for the user. */
export const VOTES = { approve: 10, suggestions: 5, wait: -5, reject: -10 } as const;
export type Vote = keyof typeof VOTES;

/** A draft comment on one line: the new side's number, or the old side's for a removed line. */
export type PostComment = { path: string; line: number; removed: boolean; text: string };

/** What finds a pull request in Azure DevOps. */
export type PostRef = Pick<Pull, "organization" | "projectId" | "repositoryId" | "id">;

/** A post that stopped partway: the first `posted` comments are in Azure DevOps, the rest and the vote are not. */
export class PostError extends Error {
  constructor(
    message: string,
    readonly posted: number,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 60_000;
/** Azure DevOps' thread status for a new comment that wants an answer. */
const ACTIVE = 1;

async function send(url: string, method: "POST" | "PUT", body: unknown, auth: string, fetcher: typeof fetch) {
  const res = await fetcher(url, {
    method,
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 203) throw new Error("Azure DevOps refused the sign-in");
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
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
 * Posts `comments` in order, then `vote` as `reviewerId` (the signed-in user's Azure DevOps id). Throws `PostError`
 * with how many comments went out if one fails, so the caller keeps only the rest as drafts and nothing posts twice.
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
      await send(`${pullUrl}/threads?api-version=7.1`, "POST", threadOf(c), auth, fetcher);
      posted++;
    }
    await send(`${pullUrl}/reviewers/${at(reviewerId)}?api-version=7.1`, "PUT", { vote: VOTES[vote] }, auth, fetcher);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    const left = comments.length - posted;
    const what =
      left > 0 ? `${left} of ${comments.length} comments and the vote weren't posted` : "the vote wasn't posted";
    throw new PostError(`${why}: ${what}.`, posted);
  }
}
