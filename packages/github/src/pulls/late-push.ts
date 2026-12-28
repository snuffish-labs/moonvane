// What someone else put on your own pull request after it was approved (issue 1859). GitHub keeps no list of pushes: it
// tells who made a force push, and of any other only who wrote the commits.

import type { LatePush, Pull } from "@moonvane/pulls/protocol";
import { ask, type Json, RateLimited } from "../api/ask.js";
import { commit, inside, loginOf, nodes, personOf, text } from "../api/parts.js";

/** Read only for those that were approved at another commit than their latest. */
const LATE = `query ($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
      id
      commits(last: 100) { nodes { commit {
        oid messageHeadline committedDate author { name user { login name } } parents(first: 5) { nodes { oid } }
      } } }
      timelineItems(last: 50, itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT]) { nodes {
        ... on HeadRefForcePushedEvent { createdAt actor { login ... on User { name } } afterCommit { oid } }
      } }
    }
  }
}`;

/** Commit ids; GitHub names none for a commit it has thrown away. */
const oidOf = (at: unknown) => (inside(at).oid === undefined ? [] : [commit(inside(at).oid)]);

/** The approvals by others that stand, the newest last. */
const approvalsOf = (pull: Json) =>
  nodes(pull.latestOpinionatedReviews)
    .filter((r) => r.state === "APPROVED" && loginOf(r.author) !== loginOf(pull.author))
    .sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));

/** Whether your own pull request has moved since each approval of it. */
function movedSinceApproval(pull: Json, me: string): boolean {
  const approvals = approvalsOf(pull);
  return (
    loginOf(pull.author) === me &&
    approvals.length > 0 &&
    !approvals.some((r) => oidOf(r.commit)[0] === pull.headRefOid)
  );
}

/** Those of `commits` that aren't in the history of any in `known`; null when it has none of those. */
function newSince(commits: Json[], known: readonly string[]): Json[] | null {
  const parents = new Map(commits.map((c) => [commit(c.oid), nodes(c.parents).flatMap(oidOf)]));
  const left = known.filter((id) => parents.has(id));
  if (left.length === 0) return null;
  const old = new Set<string>();
  for (let id = left.pop(); id !== undefined; id = left.pop()) {
    if (old.has(id)) continue;
    old.add(id);
    left.push(...(parents.get(id) ?? []));
  }
  return commits.filter((c) => !old.has(commit(c.oid)));
}

/** What others put on `pull`, by its commits and force pushes in `read`; null when all of it is approved, or yours. */
function lateIn(pull: Json, read: Json, me: string): LatePush | null {
  const approvals = approvalsOf(pull);
  const approved = Date.parse(text(approvals.at(-1)?.submittedAt, "when it was approved"));
  const forced = nodes(read.timelineItems).filter((e) => Date.parse(text(e.createdAt, "a date")) > approved);
  // A force push of yours can write the approved commits anew, and what it left is what you had.
  const rewritten = forced.at(-1);
  const known = rewritten ? oidOf(rewritten.afterCommit) : approvals.flatMap((r) => oidOf(r.commit));
  const fresh = newSince(
    nodes(read.commits).map((n) => inside(n.commit)),
    known,
  );
  if (!fresh) throw new Error("GitHub doesn't list the commit it was approved at");
  const mine = new Set([me, personOf(pull.author).name]);
  // A commit whose address belongs to no account has only the name in it.
  const writerOf = ({ author }: Json) => {
    const { user, name } = inside(author);
    return user ? personOf(user) : { id: text(name, "who wrote a commit"), name: text(name, "who wrote a commit") };
  };
  const theirs = fresh.filter((c) => !mine.has(writerOf(c).id));
  const pushes = forced.filter((e) => loginOf(e.actor) !== me);
  const [last, push] = [theirs.at(-1), pushes.at(-1)];
  const head = last ? commit(last.oid) : (oidOf(push?.afterCommit)[0] ?? commit(pull.headRefOid));
  const since = approvals.flatMap((r) => oidOf(r.commit)).at(-1) ?? null;
  const by = [...pushes.map((e) => personOf(e.actor).name), ...theirs.map((c) => writerOf(c).name)];
  const all = { by: [...new Set(by)], since, head };
  // Which of its commits a force push wrote anew and which are new isn't told.
  if (push) return { ...all, pushed: true, commits: 0, subject: null, at: text(push.createdAt, "a date") };
  if (!last) return null;
  const subject = text(last.messageHeadline, "a commit's subject");
  return { ...all, pushed: false, commits: theirs.length, subject, at: text(last.committedDate, "a date") };
}

/** What others put on each of your own among `open` since it was approved, by its id in GraphQL; nothing for one all approved. */
export async function latePushes(
  open: readonly Json[],
  me: string,
  token: string,
  get: typeof fetch,
): Promise<Map<unknown, Pick<Pull, "late">>> {
  const pulls = open.filter((p) => movedSinceApproval(p, me));
  const all = new Map<unknown, Pick<Pull, "late">>();
  if (pulls.length === 0) return all;
  const failed = (err: unknown) => ({ late: { error: err instanceof Error ? err.message : String(err) } });
  try {
    const { data, missing } = await ask(LATE, { ids: pulls.map((p) => p.id) }, token, get);
    for (const pull of pulls) {
      const read = nodes(data).find((n) => n.id === pull.id);
      try {
        if (!read) throw new Error(missing.join(" ") || "GitHub sent no commits of it");
        const late = lateIn(pull, read, me);
        if (late) all.set(pull.id, { late });
      } catch (err) {
        all.set(pull.id, failed(err));
      }
    }
  } catch (err) {
    // The whole read waits then.
    if (err instanceof RateLimited) throw err;
    for (const pull of pulls) all.set(pull.id, failed(err));
  }
  return all;
}
