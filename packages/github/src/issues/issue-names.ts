// What a comment on an issue can name (plan GH11): people by `@` and their login, and issues and pull requests by `#`.
// Read only.

import { ask, type Json } from "../api/ask.js";
import type { IssueKey, LinkableOnGitHub } from "../protocol.js";
import { count, inside, listIn, repositoryOf, text, typeOf } from "./issues.js";

const PEOPLE = `query ($owner: String!, $name: String!, $after: String) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    assignableUsers(first: 100, after: $after) { pageInfo { hasNextPage endCursor } nodes { id login } }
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

/** Everyone the repository's issues can be given to, and who asks. */
export async function assignableIn(key: IssueKey, token: string, get: typeof fetch) {
  const all: Json[] = [];
  let after: unknown = null;
  for (;;) {
    const { data, missing } = await ask(PEOPLE, { ...ofRepository(key), after }, token, get);
    const { assignableUsers } = inside(data.repository);
    if (!assignableUsers) throw new Error(missing.join(" ") || "GitHub didn't say who is in the repository");
    all.push(...listIn(assignableUsers));
    const page = inside(inside(assignableUsers).pageInfo);
    if (page.hasNextPage !== true) return { all, me: inside(data.viewer).login };
    after = page.endCursor;
  }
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
