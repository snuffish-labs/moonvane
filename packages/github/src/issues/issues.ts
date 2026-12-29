// Your open issues on GitHub: those assigned to you in the repositories you track (plan GH8), read in the sync process
// after the pull requests.

import { isObject } from "@moonvane/core/json-file";
import { ask, type Json } from "../api/ask.js";
import type { IssuePerson, IssueRow, NearIssue } from "../protocol.js";

/** What a read brought. `missing`: what was left out, and why. */
export type IssuesRead = { issues: IssueRow[]; missing: string[] };

export const PAGE = 100;
/** Past these a search finds nothing more. */
const FOUND_MOST = 1000;

/** `status` is null where GitHub hasn't turned issue statuses on, and for an issue from before them. */
const MINE = `query ($search: String!, $after: String) {
  search(type: ISSUE, query: $search, first: ${PAGE}, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ... on Issue {
      number title url updatedAt
      repository { databaseId name owner { login } }
      milestone { title }
      issueType { name }
      status { name category { key } }
      closedByPullRequestsReferences(first: 10) { nodes { state isDraft } }
    } }
  }
}`;

/** What an issue beside another, or in a list of any, is asked for. */
export const NEAR = `number title state
  repository { name owner { login } }
  issueType { name }
  status { name category { key } }
  closedByPullRequestsReferences(first: 10) { nodes { state isDraft } }
  assignees(first: 20) { nodes { login name } }`;

export const inside = (v: unknown): Json => (isObject(v) ? v : {});
export const text = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new Error(`GitHub sent an issue without ${what}`);
  return v;
};
export const count = (v: unknown, what: string): number => {
  if (typeof v !== "number") throw new Error(`GitHub sent an issue without ${what}`);
  return v;
};
export const listIn = (v: unknown): Json[] => {
  const { nodes } = inside(v);
  return Array.isArray(nodes) ? nodes.filter(isObject) : [];
};

/** GitHub has one category for both of its statuses for work under way, so their names tell them apart. */
const IN_REVIEW = "In review";

/**
 * What its status asks of you. Without one it goes by the open pull requests that close it, which is how GitHub moves
 * a status by itself: a draft means under way, and one that is ready means in review.
 */
export function stateOf(issue: Json): Pick<IssueRow, "state" | "category"> {
  if (isObject(issue.status)) {
    const state = text(issue.status.name, "its status");
    if (inside(issue.status.category).key !== "started") return { state, category: "proposed" };
    return { state, category: state === IN_REVIEW ? "resolved" : "inProgress" };
  }
  const pulls = listIn(issue.closedByPullRequestsReferences).filter((p) => p.state === "OPEN");
  const category = pulls.length === 0 ? "proposed" : pulls.some((p) => p.isDraft === false) ? "resolved" : "inProgress";
  return { state: "Open", category };
}

/** Its repository, by its full name and its own. */
export function repositoryOf(issue: Json): { organization: string; project: string } {
  const { name, owner } = inside(issue.repository);
  const project = text(name, "its repository");
  return { organization: `${text(inside(owner).login, "its owner")}/${project}`, project };
}

export function sprintOf(issue: Json): string {
  const { project } = repositoryOf(issue);
  const { title } = inside(issue.milestone);
  return typeof title === "string" ? `${project}\\${title}` : project;
}

/** Few repositories outside an organization have types. */
export function typeOf(issue: Json): string {
  const { name } = inside(issue.issueType);
  return typeof name === "string" ? name : "Issue";
}

/** Someone deleted their account: GitHub sends nobody and shows @ghost. */
export function personOf(person: unknown, me: string): IssuePerson {
  const { login, name } = inside(person);
  const id = typeof login === "string" ? login : "ghost";
  return { id, name: typeof name === "string" && name ? name : id, ...(id === me && { you: true }) };
}

/** Everyone who has it, you first. */
export function peopleIn(issue: Json, me: string): IssuePerson[] {
  const have = listIn(issue.assignees).map((one) => personOf(one, me));
  return [...have.filter((one) => one.you), ...have.filter((one) => !one.you)];
}

export function nearOf(issue: Json, me: string): NearIssue {
  const { organization } = repositoryOf(issue);
  const { state, category } = stateOf(issue);
  const closed = issue.state === "CLOSED";
  return {
    organization,
    id: count(issue.number, "its number"),
    type: typeOf(issue),
    title: text(issue.title, "a title"),
    // Without a status it says no more than that it is closed.
    state: closed && issue.status === null ? "Closed" : state,
    category: closed ? "finished" : category,
    assigned: peopleIn(issue, me)[0] ?? null,
  };
}

/** One issue, checked here where it enters. */
const rowOf = (issue: Json): IssueRow => ({
  ...repositoryOf(issue),
  repositoryId: String(count(inside(issue.repository).databaseId, "its repository")),
  id: count(issue.number, "its number"),
  type: typeOf(issue),
  title: text(issue.title, "a title"),
  ...stateOf(issue),
  sprint: sprintOf(issue),
  changed: text(issue.updatedAt, "a date"),
  url: text(issue.url, "an address"),
});

/** Your open issues in the repositories with the ids `tracked`, the ones changed last first. */
export async function readIssues(tracked: readonly string[], token: string, get: typeof fetch): Promise<IssuesRead> {
  const issues: IssueRow[] = [];
  const missing = new Set<string>();
  let after: string | null = null;
  // Not even asked while no repository is tracked.
  while (tracked.length > 0) {
    const search = "is:issue is:open archived:false assignee:@me sort:updated-desc";
    const answer = await ask(MINE, { search, after }, token, get);
    for (const why of answer.missing) missing.add(why);
    const found = inside(answer.data.search);
    for (const issue of listIn(found)) {
      if (tracked.includes(String(inside(issue.repository).databaseId))) issues.push(rowOf(issue));
    }
    const { hasNextPage, endCursor } = inside(found.pageInfo);
    if (hasNextPage !== true) {
      if (typeof found.issueCount === "number" && found.issueCount > FOUND_MOST)
        missing.add(`GitHub found ${found.issueCount} open issues of yours, and lists only ${FOUND_MOST}.`);
      break;
    }
    after = text(endCursor, "a next page");
  }
  issues.sort((a, b) => b.changed.localeCompare(a.changed));
  return { issues, missing: [...missing] };
}
