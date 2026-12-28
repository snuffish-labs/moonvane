// Every issue of the repositories you track (plan GH8), for Work's All items: the newest first, or those with some words
// in their title or with a number.

import { ask, type Json } from "../api/ask.js";
import type { FoundIssue, FoundIssues, IssueSearch } from "../protocol.js";
import { count, inside, listIn, NEAR, nearOf, repositoryOf, sprintOf, text } from "./issues.js";

const PAGE = 50;
const YEAR = 365 * 24 * 60 * 60_000;

const FOUND = `${NEAR} url createdAt updatedAt milestone { title } parent { number title }`;

// Only the advanced search reads brackets and OR; the plain one then finds nothing, and says no error.
const SEARCH = `query ($search: String!, $old: String!, $after: String) {
  viewer { login }
  search(type: ISSUE_ADVANCED, query: $search, first: ${PAGE}, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ... on Issue { ${FOUND} } }
  }
  old: search(type: ISSUE_ADVANCED, query: $old, first: 1) { issueCount }
}`;

function foundOf(issue: Json, me: string): FoundIssue {
  const { number, title } = inside(issue.parent);
  return {
    ...nearOf(issue, me),
    project: repositoryOf(issue).project,
    sprint: sprintOf(issue),
    created: text(issue.createdAt, "a date"),
    changed: text(issue.updatedAt, "a date"),
    parent: typeof number === "number" ? { id: number, title: text(title, "its parent's title") } : null,
    url: text(issue.url, "an address"),
  };
}

/** The issues with a number, which GitHub's search doesn't find: one in each repository at most. */
async function numbered(number: number, names: readonly string[], token: string, get: typeof fetch) {
  const each = names.map((full, i) => {
    const [owner, name] = full.split("/").map((part) => JSON.stringify(part));
    return `r${i}: repository(owner: ${owner}, name: ${name}) { issue(number: ${number}) { ${FOUND} } }`;
  });
  const { data } = await ask(`query { viewer { login } ${each.join("\n")} }`, {}, token, get);
  const me = text(inside(data.viewer).login, "who you are");
  // A repository without it answers null, and says so among what is missing.
  return names.flatMap((_, i) => {
    const { issue } = inside(data[`r${i}`]);
    return issue ? [foundOf(inside(issue), me)] : [];
  });
}

/** `names`: the repositories to look in, by their full names. `after`: where the page before ended. */
export async function searchIssues(
  names: readonly string[],
  { words, order, done }: IssueSearch,
  after: string | null,
  token: string,
  get: typeof fetch,
): Promise<FoundIssues> {
  if (names.length === 0) return { total: 0, old: null, items: [], next: null, missing: [] };
  // In quotes a word is only a word: `repo:` in one would else look outside the repositories you track.
  const quoted = words.split(/\s+/).flatMap((w) => (w.replaceAll('"', "") ? [`"${w.replaceAll('"', "")}"`] : []));
  // A space between them would ask for an issue that is in every one.
  const within = `(${names.map((n) => `repo:${n}`).join(" OR ")})`;
  // With words the done ones are looked through too, as in Azure DevOps.
  const where = ["is:issue", within, ...(done || quoted.length > 0 ? [] : ["is:open"])];
  const search = [...where, ...quoted, ...(quoted.length > 0 ? ["in:title"] : [])];
  const sort = `sort:${order === "created" ? "created" : "updated"}-desc`;
  const before = new Date(Date.now() - YEAR).toISOString().slice(0, 10);
  const asked = { search: [...search, sort].join(" "), old: [...where, `created:<${before}`].join(" "), after };
  const number = /^#?(\d{1,9})$/.exec(words.trim())?.[1];
  const [{ data, missing }, byNumber] = await Promise.all([
    ask(SEARCH, asked, token, get),
    number && after === null ? numbered(Number(number), names, token, get) : [],
  ]);
  const me = text(inside(data.viewer).login, "who you are");
  const found = inside(data.search);
  const titled = listIn(found).map((issue) => foundOf(issue, me));
  const own = byNumber.filter((n) => !titled.some((t) => t.organization === n.organization && t.id === n.id));
  const { hasNextPage, endCursor } = inside(found.pageInfo);
  return {
    total: count(found.issueCount, "how many there are") + own.length,
    old: quoted.length > 0 ? null : count(inside(data.old).issueCount, "how many are old"),
    items: [...own, ...titled],
    next: hasNextPage === true ? text(endCursor, "a next page") : null,
    missing,
  };
}
