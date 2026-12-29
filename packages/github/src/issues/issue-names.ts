// What a comment on an issue can name (plan GH11): people by `@` and their login, and issues and pull requests by `#`.
// Also who can have an issue, and which milestones it can be in.
// Read only.

import { ask, type Json } from "../api/ask.js";
import type { IssueKey, LinkableOnGitHub } from "../protocol.js";
import { count, inside, listIn, personOf, repositoryOf, text, typeOf } from "./issues.js";

const PEOPLE = `query ($owner: String!, $name: String!, $after: String) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    assignableUsers(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id login name } }
  }
}`;

const MILESTONES = `query ($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    milestones(first: 100, after: $after, states: OPEN, orderBy: { field: DUE_DATE, direction: ASC }) {
      pageInfo { hasNextPage endCursor } nodes { id title }
    }
  }
}`;

const NAMED = `__typename
  ... on Issue { number title issueType { name } repository { name owner { login } } }
  ... on PullRequest { number title repository { name owner { login } } }`;

const NUMBERED = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { found: issueOrPullRequest(number: $number) { ${NAMED} } }
}`;

const FOUND = `query ($search: String!) { search(type: ISSUE, query: $search, first: 20) { nodes { ${NAMED} } } }`;

const ofRepository = ({ organization }: IssueKey) => {
  const [owner, name] = organization.split("/");
  return { owner, name };
};

/** Every page of a list of the repository's, and who asks. `what`: what it is called when GitHub doesn't send it. */
async function allIn(
  query: string,
  list: string,
  what: string,
  key: IssueKey,
  token: string,
  get: typeof fetch,
): Promise<{ all: Json[]; me: unknown }> {
  const all: Json[] = [];
  let after: unknown = null;
  for (;;) {
    const { data, missing } = await ask(query, { ...ofRepository(key), after }, token, get);
    const found = inside(data.repository)[list];
    if (!found) throw new Error(missing.join(" ") || `GitHub didn't say ${what}`);
    all.push(...listIn(found));
    const page = inside(inside(found).pageInfo);
    if (page.hasNextPage !== true) return { all, me: inside(data.viewer).login };
    after = page.endCursor;
  }
}

/** Everyone the repository's issues can be given to, and who asks. */
export const assignableIn = (key: IssueKey, token: string, get: typeof fetch) =>
  allIn(PEOPLE, "assignableUsers", "who is in the repository", key, token, get);

/** By the names people read, with their logins as `id`. */
export async function teamOf(key: IssueKey, token: string, get: typeof fetch) {
  const { all, me } = await assignableIn(key, token, get);
  return all.map((one) => personOf(one, text(me, "who you are")));
}

/** The repository's open milestones, the one due first on top. */
export async function milestonesIn(key: IssueKey, token: string, get: typeof fetch) {
  const { all } = await allIn(MILESTONES, "milestones", "which milestones there are", key, token, get);
  return all.map((one) => ({ id: text(one.id, "a milestone's id"), title: text(one.title, "a milestone's title") }));
}

/** By their logins, which is what GitHub reads after an `@`. */
export async function peopleOf(key: IssueKey, token: string, get: typeof fetch) {
  const { all, me } = await assignableIn(key, token, get);
  return all.map(({ login }) => {
    const name = text(login, "a person's name");
    return { id: name, name, ...(login === me && { you: true as const }) };
  });
}

const linkableOf = (found: Json): LinkableOnGitHub => ({
  sign: "#",
  id: count(found.number, "its number"),
  title: text(found.title, "a title"),
  type: found.__typename === "PullRequest" ? "Pull request" : typeOf(found),
  project: repositoryOf(found).project,
});

export async function linkablesFor(
  key: IssueKey,
  query: string,
  token: string,
  get: typeof fetch,
): Promise<LinkableOnGitHub[]> {
  if (/^\d+$/.test(query)) {
    // A number that is none answers null, and says so among what is missing.
    const { data } = await ask(NUMBERED, { ...ofRepository(key), number: Number(query) }, token, get);
    const { found } = inside(data.repository);
    return found ? [linkableOf(inside(found))] : [];
  }
  // In quotes a word is only a word: `repo:` in one would else look in other repositories.
  const words = query
    .split(/\s+/)
    .map((word) => word.replace(/["\\]/g, ""))
    .filter(Boolean);
  if (words.length === 0) return [];
  const search = `repo:${key.organization} in:title ${words.map((word) => `"${word}"`).join(" ")}`;
  const { data } = await ask(FOUND, { search }, token, get);
  return listIn(data.search).map(linkableOf);
}
