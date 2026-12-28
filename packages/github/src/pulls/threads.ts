// The comment threads on a pull request on GitHub (plan GH4): those on its lines and files, and what people said on the
// whole pull request. No Electron import: callers pass `fetch` in.

import type { PullCheckout } from "@moonvane/pulls";
import type { PullIteration, PullThread, ThreadComment } from "@moonvane/pulls/protocol";
import type { Json } from "../api/ask.js";
import { count, inside, nodes, personOf, text } from "../api/parts.js";
import { askOfPull, nextOf } from "./pushes.js";

// Comments have outgrown `databaseId`, which is 32 bits.
const SAID = "fullDatabaseId body createdAt author { __typename login ... on User { name } }";
/** One question a list: they are paged apart. */
const LISTS = {
  threads: `list: reviewThreads(first: 50, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { id isResolved path line startLine diffSide comments(first: 100) { nodes { ${SAID} state originalCommit { oid } } } }
  }`,
  comments: `list: comments(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${SAID} } }`,
  reviews: `list: reviews(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { ${SAID} state } }`,
};

async function all(what: keyof typeof LISTS, pull: PullCheckout, token: string, get: typeof fetch): Promise<Json[]> {
  const query = `query ($owner: String!, $name: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${LISTS[what]} } }
  }`;
  const found: Json[] = [];
  for (let after: string | null = null; ; ) {
    const { list } = await askOfPull(query, pull, after, token, get);
    found.push(...nodes(list));
    after = nextOf(list);
    if (!after) return found;
  }
}

function commentOf(c: Json): ThreadComment {
  const { id, name } = personOf(c.author);
  return {
    id: count(Number(text(c.fullDatabaseId, "a comment's number")), "a comment"),
    author: name,
    authorId: id,
    ...(inside(c.author).__typename === "Bot" && { bot: true as const }),
    text: text(c.body, "a comment"),
    published: text(c.createdAt, "a date"),
  };
}

/** What you wrote in a review you haven't sent is yours alone. */
const isSent = (c: Json) => c.state !== "PENDING";

function threadOf(t: Json, pushes: readonly PullIteration[]): PullThread | null {
  const sent = nodes(t.comments).filter(isSent);
  const [first, ...rest] = sent;
  if (!first) return null;
  const comments = [commentOf(first), ...rest.map(commentOf)] as const;
  const { oid } = inside(first.originalCommit);
  const push = pushes.find((p) => p.head === oid || p.commits.some((c) => c.id === oid));
  // None once the lines are gone, and for a thread on the whole file.
  const line = typeof t.line === "number" ? t.line : null;
  const removed = line !== null && t.diffSide === "LEFT";
  const from = typeof t.startLine === "number" && line !== null && !removed && t.startLine < line ? t.startLine : null;
  return {
    id: comments[0].id,
    status: t.isResolved === true ? "fixed" : "active",
    path: text(t.path, "a file"),
    line,
    removed,
    ...(from !== null && { from }),
    comments: [...comments],
    iteration: push?.id ?? null,
  };
}

const onWhole = (c: Json): PullThread => {
  const comment = commentOf(c);
  const whole = { path: null, line: null, removed: false, iteration: null } as const;
  return { id: comment.id, status: "comment", ...whole, comments: [comment] };
};

const startOf = (t: PullThread) => t.comments[0]?.published ?? "";

/** What GitHub calls each thread, by the number of its first comment. */
export async function threadIds(pull: PullCheckout, token: string, get: typeof fetch): Promise<Map<number, string>> {
  const threads = await all("threads", pull, token, get);
  const first = (t: Json) => nodes(t.comments).filter(isSent)[0];
  return new Map(
    threads.flatMap((t) => {
      const c = first(t);
      return c ? [[commentOf(c).id, text(t.id, "a thread")]] : [];
    }),
  );
}

/** The pull request's threads, oldest first; `pushes` says which of them each was written on. */
export async function pullThreads(
  pull: PullCheckout,
  pushes: readonly PullIteration[],
  token: string,
  get: typeof fetch,
): Promise<PullThread[]> {
  const [threads, comments, reviews] = await Promise.all([
    all("threads", pull, token, get),
    all("comments", pull, token, get),
    all("reviews", pull, token, get),
  ]);
  const said = [...comments, ...reviews.filter((r) => isSent(r) && r.body !== "")];
  return [...threads.map((t) => threadOf(t, pushes)).filter((t) => t !== null), ...said.map(onWhole)].sort((a, b) =>
    startOf(a).localeCompare(startOf(b)),
  );
}
