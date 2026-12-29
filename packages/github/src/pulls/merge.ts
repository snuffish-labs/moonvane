// Merging your own pull request on GitHub (plan GH7, decision 0061), or putting it in its target's merge queue. Nothing
// calls it but the button of the dialog that says what will happen. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { MERGE_WAYS, type MergeWay } from "@moonvane/pulls/protocol";
import { type Json, RateLimited } from "../api/ask.js";
import { inside } from "../api/parts.js";
import { isNo, send, urlOf } from "./post.js";
import type { ReadPull } from "./pushes.js";

/** What you chose in the merge dialog, and the commit you saw when you chose it. */
export type GitHubMergeAsk = {
  head: string;
  /** Null to put it in the merge queue, which decides the way. */
  way: MergeWay | null;
  deleteBranch: boolean;
};

/** `merging`: GitHub took it and is still at it. `queued`: it is in the merge queue, so it isn't merged yet. */
export type GitHubMergeState = "merged" | "merging" | "queued";

/** What a merge sent to GitHub came to. `end` follows one it is still at, once, and says or throws how that went. */
export type Took = { state: "merged" | "queued" } | { state: "merging"; end: () => Promise<"merged" | "queued"> };

type Clock = { wait: (ms: number) => Promise<void>; now: () => number };
type Merging = Pick<ReadPull, "organization" | "repository" | "id"> & { source: string };

/** How long to look for how a merge went, and how often. `patient`: a look that got no answer is tried again. */
type Looking = { forMs: number; everyMs: number; patient?: true };
/** While the dialog waits for it. */
const AT_ONCE: Looking = { forMs: 10_000, everyMs: 1000 };
/** After that, while its row says that the merge is sent. */
const LATER: Looking = { forMs: 600_000, everyMs: 5000, patient: true };

const CLOCK: Clock = { wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now: () => Date.now() };
const whyOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The window's merge of a pull request on GitHub, checked where it enters main. */
export function gitHubMergeOf(value: unknown): GitHubMergeAsk {
  const { head, way, deleteBranch } = isObject(value) ? value : ({} as Json);
  const known = way === null ? null : MERGE_WAYS.find((w) => w === way);
  if (
    typeof head !== "string" ||
    !/^[0-9a-f]{40,64}$/.test(head) ||
    known === undefined ||
    typeof deleteBranch !== "boolean"
  )
    throw new Error("A merge on GitHub needs the commit you saw, the way to merge and whether to delete the branch");
  if (known === null && deleteBranch) throw new Error("A branch in the merge queue can't be deleted yet");
  return { head, way: known, deleteBranch };
}

/**
 * Merges the pull request at `ask.head`, or queues it, then looks for some seconds how it went: GitHub answers before the
 * merge is done. Sends it at most once, and nothing when the branch has moved. Throws with why, and whether it was
 * merged as far as GitHub says.
 */
export async function mergeOnGitHub(
  pull: Merging,
  ask: GitHubMergeAsk,
  token: string,
  get: typeof fetch,
  clock: Clock = CLOCK,
): Promise<Took> {
  const url = `${urlOf(pull)}/pulls/${pull.id}`;
  await stillAsSeen(url, pull.id, ask.head, token, get);
  const body = {
    sha: ask.head,
    merge_action: ask.way ? "direct_merge" : "merge_queue",
    ...(ask.way && { merge_method: ask.way }),
    bypass_rules: false,
  };
  let taken: unknown;
  const wentBy = async (looking: Looking): Promise<GitHubMergeState> => {
    const until = clock.now() + looking.forMs;
    const look = { ...looking, until, clock };
    let state: GitHubMergeState;
    try {
      taken ??= await send(`${url}/merge-async`, body, token, get, "PUT").catch((err: unknown) => {
        throw isNo(err) ? new Stopped(err, pull.id) : err;
      });
      state = await outcome(url, pull.id, taken, look, token, get);
    } catch (err) {
      if (err instanceof Stopped) throw err;
      // With no answer, also to how it went, it may have been merged all the same. It isn't sent again.
      state = await afterNoAnswer(url, pull.id, ask.way === null, err, look, token, get);
    }
    if (state === "merged" && ask.deleteBranch) await deleteBranch(pull, ask.head, token, get);
    return state;
  };
  const state = await wentBy(AT_ONCE);
  if (state !== "merging") return { state };
  const end = async () => {
    const went = await wentBy(LATER);
    if (went !== "merging") return went;
    throw new Error(
      `GitHub is still at it after ${LATER.forMs / 60_000} minutes: ${unsure(pull.id, ask.way === null, true)}`,
    );
  };
  return { state, end };
}

/** GitHub says the merge came to nothing. */
class Stopped extends Error {
  constructor(why: unknown, id: number) {
    super(`${whyOf(why).replace(/\.$/, "")}. #${id} wasn't merged.`, { cause: why });
  }
}

/** The merge went through, but not all you asked with it. */
export class BranchLeft extends Error {}

/** Throws unless the pull request is open at the commit you saw. */
async function stillAsSeen(url: string, id: number, head: string, token: string, get: typeof fetch): Promise<void> {
  const now = inside(
    await send(url, null, token, get).catch((err: unknown) => {
      throw new Stopped(err, id);
    }),
  );
  if (now.merged === true) throw new Error(`#${id} is already merged.`);
  if (now.state !== "open") throw new Error(`#${id} is closed, so it wasn't merged.`);
  // GitHub compares it too, in words of its own.
  if (inside(now.head).sha !== head)
    throw new Error(
      `The branch has a new push you haven't seen, so #${id} wasn't merged. Look at it, then merge again.`,
    );
}

type Look = Looking & { until: number; clock: Clock };

/** Looks at the merge GitHub took, by the id it gave it, until that has ended or the time is up. */
async function outcome(
  url: string,
  id: number,
  taken: unknown,
  { until, everyMs, patient, clock }: Look,
  token: string,
  get: typeof fetch,
): Promise<GitHubMergeState> {
  const { uuid } = inside(inside(taken).details);
  let now = taken;
  for (;;) {
    const { status, details } = inside(now);
    if (status === "merged") return "merged";
    if (status === "enqueued") return "queued";
    if (status === "failed") throw new Stopped(String(inside(details).message), id);
    if (clock.now() >= until) return "merging";
    if (typeof uuid !== "string") throw new Error("GitHub gave the merge no id to follow it by");
    await clock.wait(everyMs);
    const looked = send(`${url}/merge-async/${encodeURIComponent(uuid)}`, null, token, get);
    now = await looked.catch((err: unknown) => {
      if (!patient || isNo(err)) throw err;
      return now;
    });
  }
}

/**
 * Whether a merge is done that GitHub gave no answer to, `lost` is why. A pull request in the merge queue is open too, so
 * one that was `queued` can only be told once it is merged. No more is asked once GitHub says there were too many.
 */
async function afterNoAnswer(
  url: string,
  id: number,
  queued: boolean,
  lost: unknown,
  { until, everyMs, clock }: Look,
  token: string,
  get: typeof fetch,
): Promise<"merged"> {
  let why = lost;
  for (;;) {
    let now: Json | null = null;
    if (!(why instanceof RateLimited))
      now = await send(url, null, token, get).then(inside, (err: unknown) => {
        if (err instanceof RateLimited) why = err;
        return null;
      });
    if (now?.merged === true) return "merged";
    if (why instanceof RateLimited || clock.now() >= until)
      throw new Error(`${whyOf(why)}: ${unsure(id, queued, now !== null)}`, { cause: why });
    await clock.wait(everyMs);
  }
}

/** What to do about a merge nobody can say how went; `open` when the pull request was seen to be. */
function unsure(id: number, queued: boolean, open: boolean): string {
  if (queued) return `#${id} may be in the merge queue. Check it before putting it there again.`;
  return `${open ? `#${id} is still open. Check it` : `It may have been merged. Check #${id}`} before merging again.`;
}

/** Deletes the branch of a merged pull request, unless it has commits that weren't merged. */
async function deleteBranch(pull: Merging, head: string, token: string, get: typeof fetch): Promise<void> {
  const branch = pull.source.split("/").map(encodeURIComponent).join("/");
  try {
    const { object } = inside(await send(`${urlOf(pull)}/git/ref/heads/${branch}`, null, token, get));
    if (inside(object).sha !== head) throw new Error("it has a push that wasn't merged");
    await send(`${urlOf(pull)}/git/refs/heads/${branch}`, null, token, get, "DELETE");
  } catch (err) {
    throw new BranchLeft(`#${pull.id} is merged, but its branch ${pull.source} is still there: ${whyOf(err)}`);
  }
}
