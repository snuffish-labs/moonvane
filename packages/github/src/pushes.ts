// A pull request's pushes on GitHub and what each changed (plan GH4). GitHub keeps no list of pushes, so MoonVane tells
// them from its timeline: the commits it was at before and after each force push, those people reviewed, and the last. The
// changes are git's own, in MoonVane's clone, so neither a fork, a force push nor a large file leaves any out.

import { diffTrees, type FileDiff, git } from "@moonvane/core/diff";
import { keepCommits, type PullCheckout } from "@moonvane/pulls";
import type { PullIteration, PushRange } from "@moonvane/pulls/protocol";
import { ask, type Json } from "./ask.js";
import { commit, inside, loginOf, nodes, personOf, text } from "./parts.js";

/** The pull request to read, and your login. */
export type ReadPull = PullCheckout & { me: string };

const TIMELINE = `query ($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    headRefOid baseRefOid
    timelineItems(first: 100, after: $after, itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT, PULL_REQUEST_REVIEW]) {
      pageInfo { hasNextPage endCursor }
      nodes {
        __typename
        ... on HeadRefForcePushedEvent {
          createdAt actor { login ... on User { name } } beforeCommit { oid } afterCommit { oid }
        }
        ... on PullRequestReview { state author { login } commit { oid } }
      }
    }
  } }
}`;

/** One pull request's part of an answer, or why GitHub gave none. */
export async function askOfPull(
  query: string,
  { organization, repository, id }: PullCheckout,
  after: string | null,
  token: string,
  get: typeof fetch,
): Promise<Json> {
  const variables = { owner: organization, name: repository, number: id, after };
  const { data, missing } = await ask(query, variables, token, get);
  const { pullRequest } = inside(data.repository);
  if (typeof pullRequest !== "object" || pullRequest === null)
    throw new Error(missing.join(" ") || `GitHub has no pull request #${id} in ${organization}/${repository}`);
  return inside(pullRequest);
}

/** The cursor of the next page of a list, or null at its end. */
export function nextOf(list: unknown): string | null {
  const { hasNextPage, endCursor } = inside(inside(list).pageInfo);
  return hasNextPage === true ? text(endCursor, "a page's end") : null;
}

/** A commit the pull request was at. `by` and `at` are who pushed it and when, where GitHub says. */
type Head = { commit: string; by: { id: string; name: string } | null; at: string | null };

/** What the timeline says: the commits its pushes left it at in the order it tells of them, and where it is now. */
type Timeline = {
  told: { commit: string; pushed: Head | null }[];
  head: string;
  base: string;
  /** The commit your last review was on. */
  reviewed: string | null;
};

/** GitHub names no commit it has thrown away. */
const oidOf = (at: unknown) => (inside(at).oid === undefined ? null : commit(inside(at).oid));

/** The commits one event of the timeline tells of. */
function toldBy(event: Json): Timeline["told"] {
  if (event.__typename === "PullRequestReview") {
    const at = oidOf(event.commit);
    return at ? [{ commit: at, pushed: null }] : [];
  }
  const [before, now] = [oidOf(event.beforeCommit), oidOf(event.afterCommit)];
  const pushed = { by: personOf(event.actor), at: text(event.createdAt, "a date") };
  return [
    ...(before ? [{ commit: before, pushed: null }] : []),
    ...(now ? [{ commit: now, pushed: { commit: now, ...pushed } }] : []),
  ];
}

async function timelineOf(pull: ReadPull, token: string, get: typeof fetch): Promise<Timeline> {
  const events: Json[] = [];
  for (let after: string | null = null; ; ) {
    const read = await askOfPull(TIMELINE, pull, after, token, get);
    // A review you haven't sent is none yet.
    events.push(...nodes(read.timelineItems).filter((e) => e.state !== "PENDING"));
    after = nextOf(read.timelineItems);
    if (after) continue;
    const yours = events.findLast((e) => e.__typename === "PullRequestReview" && loginOf(e.author) === pull.me);
    return {
      told: events.flatMap(toldBy),
      head: commit(read.headRefOid),
      base: commit(read.baseRefOid),
      reviewed: oidOf(yours?.commit),
    };
  }
}

const lines = (out: string) => out.split("\n").filter(Boolean);

/** Whether `older` is in `newer`'s history. */
const isIn = async (repo: string, older: string, newer: string) =>
  (await git(repo, ["rev-list", "--max-count=1", older, `^${newer}`])).trim() === "";

/** Where a commit goes among `heads`: someone can review a push after the next one came. */
async function placeOf(repo: string, at: string, heads: readonly Head[]): Promise<number> {
  for (const [i, h] of heads.entries()) if (await isIn(repo, at, h.commit)) return i;
  return heads.length;
}

/** The commits the pull request was at, oldest first, of those the clone has. */
async function headsOf(repo: string, { told, head }: Timeline, kept: ReadonlySet<string>): Promise<Head[]> {
  const heads: Head[] = [];
  for (const { commit: at, pushed } of told.filter((t) => kept.has(t.commit))) {
    if (pushed && heads.at(-1)?.commit !== at) heads.push(pushed);
    else if (!heads.some((h) => h.commit === at))
      heads.splice(await placeOf(repo, at, heads), 0, { commit: at, by: null, at: null });
  }
  if (heads.at(-1)?.commit !== head) heads.push({ commit: head, by: null, at: null });
  return heads;
}

/** A pull request's pushes as they were last listed, and where they are kept. */
type Listed = { repo: string; heads: string[]; base: string };

export class PullPushes {
  /** What the window last listed, by pull request: a range it asks for names those pushes, also when one came since. */
  private readonly listed = new Map<string, Listed>();

  constructor(
    private readonly clones: string,
    private readonly fetcher: typeof fetch,
  ) {}

  /** The pull request's pushes, oldest first. */
  async list(pull: ReadPull, token: string): Promise<PullIteration[]> {
    const { repo, heads, base, reviewed } = await this.read(pull, token);
    this.listed.set(keyOf(pull), { repo, base, heads: heads.map((h) => h.commit) });
    const pushes: PullIteration[] = [];
    for (const [i, { commit: head, by, at }] of heads.entries()) {
      const before = heads[i - 1]?.commit;
      const [who = "", when = ""] = (await git(repo, ["log", "-1", "--format=%an%x00%cI", head])).trim().split("\0");
      const brought = [head, `^${base}`, ...(before ? [`^${before}`] : [])];
      const paths = (await changedBetween(repo, base, before ?? null, head)).map((f) => f.path);
      pushes.push({
        id: i + 1,
        author: by?.name ?? who,
        ...(by && { authorId: by.id }),
        created: at ?? when,
        head,
        commits: lines(await git(repo, ["log", "--format=%H%x00%s", ...brought, "--"])).map((line) => {
          const [id = "", message = ""] = line.split("\0");
          return { id, message };
        }),
        files: paths.length,
        paths,
        reviewed: head === reviewed,
      });
    }
    return pushes;
  }

  /** The pull request's changed files, or those from one push to another, and the clone that has them. */
  async diff(pull: ReadPull, range: PushRange | null, token: string): Promise<{ repo: string; files: FileDiff[] }> {
    if (!range) {
      const { repo, heads, base } = await this.read(pull, token);
      return { repo, files: await changedBetween(repo, base, null, heads.at(-1)?.commit ?? base) };
    }
    let listed = this.listed.get(keyOf(pull));
    if (!listed) {
      const { repo, heads, base } = await this.read(pull, token);
      listed = { repo, base, heads: heads.map((h) => h.commit) };
      this.listed.set(keyOf(pull), listed);
    }
    const { repo, heads, base } = listed;
    const [from, to] = [heads[range.from - 1] ?? null, heads[range.to - 1]];
    if (!to) throw new Error(`#${pull.id} has no push ${range.to}`);
    return { repo, files: await changedBetween(repo, base, from, to) };
  }

  /** The clone with every commit the pull request was at that can still be had. */
  private async read(pull: ReadPull, token: string) {
    const timeline = await timelineOf(pull, token, this.fetcher);
    const { told, head, base, reviewed } = timeline;
    const auth = gitAuth(token);
    const wanted = [base, head, ...told.map((t) => t.commit)];
    const { repo, kept } = await keepCommits(this.clones, pull, wanted, auth, remoteOf(pull));
    if (!kept.includes(head) || !kept.includes(base))
      throw new Error(`GitHub didn't give the commits of #${pull.id}. Try again in a moment.`);
    return { repo, base, reviewed, heads: await headsOf(repo, timeline, new Set(kept)) };
  }
}

/** The repository's address for git. */
const remoteOf = ({ organization, repository }: PullCheckout) => `https://github.com/${organization}/${repository}.git`;

const keyOf = (p: PullCheckout) => `${p.repositoryId}/${p.id}`;

/** The sign-in as git sends it to GitHub. */
const gitAuth = (token: string) => `Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;

/** What `head` changes since it left the target, whose tip is `base`. */
const changesOf = async (repo: string, base: string, head: string) =>
  diffTrees(repo, (await git(repo, ["merge-base", base, head])).trim(), head);

/** What changed from the push at `from`, or from the target branch, to the one at `to`. */
async function changedBetween(repo: string, base: string, from: string | null, to: string): Promise<FileDiff[]> {
  const all = await changesOf(repo, base, to);
  if (!from) return all;
  // A rebase brings what others did to the target since. That is no part of the push.
  const names = (f: FileDiff) => (f.oldPath === undefined ? [f.path] : [f.path, f.oldPath]);
  const its = new Set([...all, ...(await changesOf(repo, base, from))].flatMap(names));
  return (await diffTrees(repo, from, to)).filter((f) => names(f).some((name) => its.has(name)));
}
