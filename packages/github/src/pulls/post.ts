// Posting to GitHub (plan GH5): your comments and verdict as one review, then your replies, then the threads you resolved.
// On your own pull request (GH6): a reply, the label Waiting for Reviewer, and marking a draft ready. Beside merge.ts,
// issue-write.ts, open-pull.ts and the push of a fix the only module that writes to GitHub; nothing calls it but the user's Post, Reply, Waiting for Reviewer and Mark ready. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import {
  type PostComment,
  type PostOutcome,
  type PostReply,
  type PostSettle,
  reviewOf,
  type SentParts,
} from "@moonvane/pulls";
import { WAITING_FOR_REVIEWER } from "@moonvane/pulls/protocol";
import { ask, type Json, RateLimited, refuse } from "../api/ask.js";
import { inside, loginOf, text } from "../api/parts.js";
import type { Placement } from "./place.js";
import { askOfPull, type ReadPull } from "./pushes.js";
import { threadIds } from "./threads.js";

/** The verdicts, as GitHub names them. None is picked for the user. */
const VERDICTS = { approve: "APPROVE", changes: "REQUEST_CHANGES", comment: "COMMENT" } as const;
export type Verdict = keyof typeof VERDICTS;

/** Your review as the window sends it: the comments on lines first, which go in one review, then the replies. */
export type GitHubReview = SentParts & { vote: Verdict };

const isReply = (c: PostComment) => c.thread !== undefined;

/** Your drafts on a pull request that no longer asks you: they go without a verdict. */
export type GitHubLeft = Pick<GitHubReview, "comments" | "settles" | "seen">;

/** The window's Post for a pull request on GitHub, checked where it enters main. Throws on anything else. */
export function gitHubReviewOf(value: unknown): GitHubReview {
  const { vote, ...review } = partsOf(value);
  if (typeof vote !== "string" || !Object.hasOwn(VERDICTS, vote))
    throw new Error(`A verdict is one of ${Object.keys(VERDICTS).join(", ")}`);
  return { ...review, vote: vote as Verdict };
}

/** The same for one that no longer asks you; a verdict in it is dropped. */
export function gitHubLeftOf(value: unknown): GitHubLeft {
  const { comments, settles, seen } = partsOf(value);
  return { comments, settles, ...(seen !== undefined && { seen }) };
}

function partsOf(value: unknown): ReturnType<typeof reviewOf> {
  const review = reviewOf(value);
  if (review.comments.some((c, i) => !isReply(c) && review.comments.slice(0, i).some(isReply)))
    throw new Error("Replies are posted after the comments on lines");
  if (review.settles.some((s) => s.status !== "fixed")) throw new Error("A thread on GitHub can only be resolved");
  return review;
}

/** GitHub said no, so nothing of that request is there. */
export class Refused extends Error {}

export const isNo = (err: unknown) => err instanceof Refused || err instanceof RateLimited;

/** GitHub's reasons, beside its headline. */
function reasonOf(body: unknown, status: number): string {
  if (!isObject(body)) return `GitHub answered ${status}`;
  const details = Array.isArray(body.errors) ? body.errors : [];
  // A merge that can't be has its reason a step further in.
  const said = [body.message ?? inside(body.details).message, ...details.map((e) => (isObject(e) ? e.message : e))];
  return said.filter((s) => typeof s === "string" && s !== "").join(": ") || `GitHub answered ${status}`;
}

export const urlOf = ({ organization, repository }: Pick<ReadPull, "organization" | "repository">) =>
  `https://api.github.com/repos/${organization}/${repository}`;

/** One request, with a body to write. Throws `Refused` when GitHub said no; else nobody knows whether it was done. */
export async function send(
  url: string,
  body: Json | null,
  token: string,
  get: typeof fetch,
  method = body ? "POST" : "GET",
): Promise<unknown> {
  const res = await get(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(60_000),
  });
  if (res.status === 204) return null;
  if (res.ok) return res.json();
  if (res.status >= 500) throw new Error(`GitHub answered ${res.status}`);
  const why = await res
    .clone()
    .json()
    .then((said: unknown) => reasonOf(said, res.status))
    .catch(() => `GitHub answered ${res.status}`);
  await refuse(res).catch((err: unknown) => {
    if (err instanceof RateLimited) throw err;
    if (res.status === 401) throw new Refused(said(err));
  });
  throw new Refused(why);
}

/** The ids of the reviews you sent on the pull request. */
async function yours(pull: ReadPull, token: string, get: typeof fetch): Promise<Set<number>> {
  const found = new Set<number>();
  for (let page = 1; ; page++) {
    const read = await send(`${urlOf(pull)}/pulls/${pull.id}/reviews?per_page=100&page=${page}`, null, token, get);
    if (!Array.isArray(read)) throw new Error("GitHub sent reviews that can't be read");
    for (const r of read.filter(isObject))
      if (typeof r.id === "number" && loginOf(r.user) === pull.me && r.state !== "PENDING") found.add(r.id);
    if (read.length < 100) return found;
  }
}

/** A comment whose line is gone, in the review's own text. */
const quote = (c: PostComment) =>
  `On \`${c.path}:${c.end === undefined ? c.line : `${c.line}-${c.end}`}\`${c.head ? `, as of ${c.head.slice(0, 7)}` : ""}:\n\n${c.text.trim()}`;

function bodyOf({ commit, placed, quoted }: Placement, vote: Verdict): Json {
  const comments = placed.map((c) => {
    const side = c.removed ? "LEFT" : "RIGHT";
    const range =
      c.end === undefined ? { line: c.line, side } : { start_line: c.line, start_side: side, line: c.end, side };
    return { path: c.path, body: c.text.trim(), ...range };
  });
  return {
    commit_id: commit,
    event: VERDICTS[vote],
    ...(quoted.length > 0 && { body: quoted.map(quote).join("\n\n---\n\n") }),
    comments,
  };
}

/** Whether GitHub has a review of yours that wasn't there `before`; asked twice, since one can take a moment to show. */
async function isThere(before: Set<number>, pull: ReadPull, token: string, get: typeof fetch, wait: Wait) {
  for (const ms of [0, 3000]) {
    await wait(ms);
    if ([...(await yours(pull, token, get))].some((id) => !before.has(id))) return true;
  }
  return false;
}

type Wait = (ms: number) => Promise<void>;
export const waitFor: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** How far a post came: what stopped it, and whether what it was at may be there all the same. */
type Went = Omit<PostOutcome, "newer"> & Held;

/** When GitHub may be asked again, if it said to wait. */
type Held = { until?: number };
const heldBy = (err: unknown): Held => (err instanceof RateLimited ? { until: err.until } : {});

const said = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The comments on lines and the verdict, as one review. Null once it is there, else why it isn't. */
async function sendReview(
  pull: ReadPull,
  at: Placement,
  vote: Verdict,
  token: string,
  get: typeof fetch,
  wait: Wait,
): Promise<({ error: string; unsure: boolean } & Held) | null> {
  const before = await yours(pull, token, get);
  try {
    await send(`${urlOf(pull)}/pulls/${pull.id}/reviews`, bodyOf(at, vote), token, get);
    return null;
  } catch (err) {
    if (isNo(err)) return { error: `${said(err)}. Nothing was posted.`, unsure: false, ...heldBy(err) };
    try {
      if (await isThere(before, pull, token, get, wait)) return null;
    } catch (unread) {
      return {
        ...heldBy(unread),
        error: `${said(err)}: GitHub didn't answer, so your review may have been posted. Check the pull request before posting again.`,
        unsure: true,
      };
    }
    return {
      error: `${said(err)}: GitHub has no such review, so nothing was posted. You can post it again.`,
      unsure: false,
    };
  }
}

/** Your words in a thread, or on the whole pull request without one. */
const say = (pull: ReadPull, thread: number | undefined, words: string, token: string, get: typeof fetch) =>
  send(
    `${urlOf(pull)}/${thread === undefined ? `issues/${pull.id}/comments` : `pulls/${pull.id}/comments/${thread}/replies`}`,
    { body: words.trim() },
    token,
    get,
  );

/** What a post sends next, for the case that MoonVane closes meanwhile. */
export const stepOnGitHub = (posted: number, comments: number) =>
  posted === 0 ? "your review" : posted < comments ? "your next reply" : "the rest";

const RESOLVE = `mutation ($thread: ID!) { resolveReviewThread(input: { threadId: $thread }) { thread { isResolved } } }`;

/**
 * Posts your review, then your replies, then resolves `settles`. A verdict of Comment alone is no review, so only the
 * rest goes. `onSent` hears how many comments and threads are there after each request, before the next goes.
 */
export async function postToGitHub(
  pull: ReadPull,
  at: Placement,
  { comments, settles, vote }: GitHubReview,
  token: string,
  get: typeof fetch,
  onSent: (posted: number, settled: number) => Promise<void>,
  wait: Wait = waitFor,
): Promise<Went> {
  const replies = comments.filter(isReply);
  let posted = comments.length - replies.length;
  let settled = 0;
  const reviews = posted > 0 || vote !== "comment";
  if (reviews) {
    const stopped = await sendReview(pull, at, vote, token, get, wait);
    if (stopped) return { posted: 0, settled: 0, ...stopped };
    await onSent(posted, settled);
  }
  const stop = (err: unknown, what: string, unsure: boolean): Went => ({
    ...{
      posted,
      settled,
      error: `${said(err)}: ${what}.`,
      unsure,
      ...(reviews && { voted: true as const }),
      ...heldBy(err),
    },
  });
  for (const [i, c] of replies.entries()) {
    try {
      // What was said on the whole pull request has no thread there: a reply is one more comment.
      const thread = c.path === "" ? undefined : c.thread;
      await say(pull, thread, c.text, token, get);
    } catch (err) {
      const unsure = !isNo(err);
      const which = `reply ${i + 1} of ${replies.length}`;
      const what = unsure
        ? `GitHub didn't answer, so ${which} may have been posted. Check the pull request before posting again`
        : `${which} wasn't posted, nor what comes after it`;
      return stop(err, what, unsure);
    }
    posted++;
    await onSent(posted, settled);
  }
  if (settles.length === 0) return { posted, settled, error: null, unsure: false };
  try {
    const ids = await threadIds(pull, token, get);
    for (const s of settles) {
      await resolve(ids, s, token, get);
      settled++;
      await onSent(posted, settled);
    }
  } catch (err) {
    return stop(err, `${settles.length - settled} of ${settles.length} threads weren't resolved`, false);
  }
  return { posted, settled, error: null, unsure: false };
}

async function resolve(ids: ReadonlyMap<number, string>, { thread }: PostSettle, token: string, get: typeof fetch) {
  const id = ids.get(thread);
  if (!id) throw new Error("GitHub no longer has a thread you resolved");
  const { data, missing } = await ask(RESOLVE, { thread: id }, token, get);
  if (!isObject(data.resolveReviewThread)) throw new Error(missing.join(" ") || "GitHub didn't resolve the thread");
}

/**
 * Your reply in a reviewer's thread on your own pull request, which it then resolves if you asked for that. Throws with
 * what of it is there when it stops.
 */
export async function postReply(pull: ReadPull, reply: PostReply, token: string, get: typeof fetch): Promise<void> {
  const ids = reply.onWhole ? null : await threadIds(pull, token, get);
  if (ids && !ids.has(reply.thread)) throw new Error("GitHub no longer has that thread, so the reply wasn't posted.");
  await say(pull, ids ? reply.thread : undefined, reply.text, token, get).catch((err: unknown) => {
    throw new Error(
      isNo(err)
        ? `${said(err)}: the reply wasn't posted.`
        : `${said(err)}: GitHub didn't answer, so the reply may have been posted. Check the thread before posting again.`,
      { cause: err },
    );
  });
  if (!ids || !reply.resolve) return;
  await resolve(ids, { thread: reply.thread, status: "fixed" }, token, get).catch((err: unknown) => {
    throw new Error(`${said(err)}: the reply was posted, but the thread wasn't resolved.`, { cause: err });
  });
}

/**
 * Sets the label Waiting for Reviewer on your own pull request, or takes it off. GitHub makes the label the first time a
 * repository gets it. Throws with whether it went out when it fails.
 */
export async function postWaiting(pull: ReadPull, on: boolean, token: string, get: typeof fetch): Promise<void> {
  const labels = `${urlOf(pull)}/issues/${pull.id}/labels`;
  const sent = on
    ? send(labels, { labels: [WAITING_FOR_REVIEWER] }, token, get)
    : send(`${labels}/${encodeURIComponent(WAITING_FOR_REVIEWER)}`, null, token, get, "DELETE");
  await sent.catch((err: unknown) => {
    const done = on ? "set" : "taken off";
    throw new Error(
      isNo(err)
        ? `${said(err)}: the label wasn't ${done}.`
        : `${said(err)}: GitHub didn't answer, so the label may have been ${done}.`,
      { cause: err },
    );
  });
}

const DRAFT = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) { id isDraft } }
}`;
const READY = `mutation ($pull: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $pull }) { pullRequest { isDraft } } }`;

/**
 * Marks your own draft ready for review, which asks its reviewers; one that is ready already is left as it is. Throws
 * with whether it went out when it fails.
 */
export async function postReady(pull: ReadPull, token: string, get: typeof fetch): Promise<void> {
  const read = () => askOfPull(DRAFT, pull, null, token, get);
  const { id, isDraft } = await read().catch((err: unknown) => {
    throw new Error(`${said(err)}: the draft wasn't marked ready.`, { cause: err });
  });
  if (isDraft === false) return;
  try {
    const { data, missing } = await ask(READY, { pull: text(id, "its id") }, token, get);
    if (inside(inside(data.markPullRequestReadyForReview).pullRequest).isDraft !== false)
      throw new Error(missing.join(" ") || "GitHub didn't mark it ready");
  } catch (err) {
    // GitHub's own trouble can come after it was done, so the pull request says whether it was.
    const now = await read().catch(() => null);
    if (now?.isDraft === false) return;
    throw new Error(
      now
        ? `${said(err)}: the draft wasn't marked ready.`
        : `${said(err)}: GitHub didn't answer, so the draft may have been marked ready.`,
      { cause: err },
    );
  }
}
