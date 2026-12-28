// The discussions on GitHub that concern you (plan GH10): in issues and pull requests that mention you, and on your own
// open issues, with who waits for whom. Read in the sync process, after the issues.

import { waiting } from "@moonvane/pulls";
import type { ItemComment, ReadDiscussion } from "@moonvane/pulls/protocol";
import { ask, type Json } from "../api/ask.js";
import { count, inside, listIn, personOf, repositoryOf, text, typeOf } from "../issues/issues.js";

/** What a read brought. `missing`: what was left out, and why. */
export type DiscussionsRead = { discussions: ReadDiscussion[]; missing: string[] };

/** Results per page of a search, and discussions per read of them: more at once and GitHub may give up. */
const PAGE = 100;
const DETAILS = 20;
/** Discussions per search, those written in last first. */
const MOST = 200;
/** A mention in what nobody wrote in for longer waits for nobody. Azure DevOps keeps one as long. */
const DAYS = 30;

const FIND = `query ($search: String!, $after: String) {
  search(type: ISSUE, query: $search, first: ${PAGE}, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on Issue { id updatedAt repository { databaseId } }
      ... on PullRequest { id updatedAt repository { databaseId } }
    }
  }
}`;

const SAID = "fullDatabaseId body lastEditedAt author { login ... on User { name } }";
const ABOUT = `__typename number title url body createdAt
  author { login ... on User { name } }
  repository { databaseId name owner { login } }
  comments(last: 100) { nodes { ${SAID} createdAt } }`;

const READ = `query ($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Issue { id ${ABOUT} issueType { name } }
    ... on PullRequest { id ${ABOUT}
      reviews(last: 100) { nodes { ${SAID} submittedAt state } }
      reviewThreads(last: 50) { nodes { comments(last: 30) { nodes { ${SAID} createdAt state } } } }
    }
  }
}`;

/** Each discussion as it was when it last changed, by GitHub's id for it, kept between reads. */
export type KnownDiscussions = Map<string, { version: string; discussion: ReadDiscussion | null }>;

/** What GitHub notifies nobody of: names in code and in a comment that doesn't show. A quote names who was named before. */
const NOT_SAID = /```[\s\S]*?(?:```|$(?![\s\S]))|`[^`\n]*`|<!--[\s\S]*?-->|^\s*>.*$/gm;
/** A name that a company manages has a `_` before the company's. */
const NAMES = /(?<![\w/@.-])@([a-z\d](?:[\w-]*[a-z\d])?)(?![\w/-])/gi;

/** Whom a comment names: someone, and you. */
function namedIn(body: string, me: string): Pick<ItemComment, "mentions" | "mentionsYou"> {
  const names = [...body.replace(NOT_SAID, "").matchAll(NAMES)].map(([, name = ""]) => name.toLowerCase());
  const you = names.includes(me.toLowerCase());
  return { ...(names.length > 0 && { mentions: true }), ...(you && { mentionsYou: true }) };
}

function commentOf(said: Json, id: number, created: unknown, me: string): ItemComment {
  const body = text(said.body, "a comment's text");
  return {
    id,
    author: personOf(said.author, me),
    text: { format: "markdown", text: body },
    created: text(created, "a comment's date"),
    edited: typeof said.lastEditedAt === "string",
    ...namedIn(body, me),
  };
}

const commentsIn = (list: unknown, me: string): ItemComment[] =>
  listIn(list)
    // What you wrote in a review you haven't sent answers nobody.
    .filter((c) => c.state !== "PENDING")
    .map((c) => commentOf(c, Number(text(c.fullDatabaseId, "a comment's number")), c.createdAt ?? c.submittedAt, me));

const byDate = (a: ItemComment, b: ItemComment) => a.created.localeCompare(b.created);

/** What it was opened with, when that names you: GitHub gives it no number of its own. */
function opening(item: Json, me: string): ItemComment[] {
  const said = commentOf(item, 0, item.createdAt, me);
  return said.mentionsYou && !said.author.you ? [said] : [];
}

function discussionOf(item: Json, me: string): ReadDiscussion | null {
  const about = {
    ...repositoryOf(item),
    repositoryId: String(count(inside(item.repository).databaseId, "its repository")),
    id: count(item.number, "its number"),
    title: text(item.title, "a title"),
    url: text(item.url, "an address"),
  };
  const talk = [...opening(item, me), ...commentsIn(item.comments, me)];
  if (item.__typename === "Issue") {
    const found = waiting(talk);
    return found && { ...about, type: typeOf(item), comments: talk, ...found };
  }
  // A thread on the code is answered in that thread, so what you wrote elsewhere since answers nothing there. A review
  // without words, such as an approval, does answer the conversation.
  const threads = listIn(item.reviewThreads).map((t) => commentsIn(t.comments, me));
  const all = [[...talk, ...commentsIn(item.reviews, me)].sort(byDate), ...threads];
  const [found] = all
    .flatMap((said) => waiting(said) ?? [])
    .filter((w) => w.waits === "you")
    .sort((a, b) => b.comment.created.localeCompare(a.comment.created));
  if (!found) return null;
  const comments = all
    .flat()
    .filter((c) => c.text.text.trim() !== "")
    .sort(byDate);
  return { ...about, type: "Pull request", comments, ...found, pull: true };
}

type Found = Map<string, string>;

/** Adds what a search finds in the repositories with the ids `tracked`, each by its id with when it last changed. */
async function find(
  search: string,
  tracked: readonly string[],
  token: string,
  get: typeof fetch,
  missing: Set<string>,
) {
  const found: Found = new Map();
  let after: string | null = null;
  while (found.size < MOST) {
    const answer = await ask(FIND, { search: `archived:false sort:updated-desc ${search}`, after }, token, get);
    for (const why of answer.missing) missing.add(why);
    const page = inside(answer.data.search);
    for (const item of listIn(page))
      if (tracked.includes(String(inside(item.repository).databaseId)))
        found.set(text(item.id, "an id"), text(item.updatedAt, "a date"));
    const { hasNextPage, endCursor } = inside(page.pageInfo);
    if (hasNextPage !== true) break;
    after = text(endCursor, "a next page");
  }
  return found;
}

/**
 * The discussions that concern you, `me`, in the repositories with the ids `tracked`, those written in last first.
 * `known` keeps what was read between reads.
 */
export async function readDiscussions(
  tracked: readonly string[],
  me: string,
  token: string,
  get: typeof fetch,
  known: KnownDiscussions,
  now = new Date(),
): Promise<DiscussionsRead> {
  if (tracked.length === 0) return { discussions: [], missing: [] };
  const missing = new Set<string>();
  const since = new Date(now.getTime() - DAYS * 86_400_000).toISOString().slice(0, 10);
  const searches = [
    `is:issue mentions:@me updated:>=${since}`,
    `is:pr mentions:@me updated:>=${since}`,
    "is:issue is:open assignee:@me comments:>0",
  ];
  const lists = await Promise.all(searches.map((search) => find(search, tracked, token, get, missing)));
  const found: Found = new Map(lists.flatMap((list) => [...list]));
  for (const id of known.keys()) if (!found.has(id)) known.delete(id);
  // An edit may leave the date as it was, so what waits for you is read each time.
  const stale = [...found].filter(([id, changed]) => {
    const kept = known.get(id);
    return kept?.version !== `${me} ${changed}` || kept.discussion?.waits === "you";
  });
  for (let i = 0; i < stale.length; i += DETAILS) {
    const some = stale.slice(i, i + DETAILS);
    const answer = await ask(READ, { ids: some.map(([id]) => id) }, token, get);
    for (const why of answer.missing) missing.add(why);
    const read = new Map(listIn(answer.data).map((item) => [item.id, item]));
    for (const [id, changed] of some) {
      const item = read.get(id);
      // One GitHub left out stays as it was read before.
      if (item) known.set(id, { version: `${me} ${changed}`, discussion: discussionOf(item, me) });
    }
  }
  const discussions = [...known.values()].flatMap(({ discussion }) => discussion ?? []);
  discussions.sort((a, b) => b.comment.created.localeCompare(a.comment.created));
  return { discussions, missing: [...missing] };
}
