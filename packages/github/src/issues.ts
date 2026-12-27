// Your open issues on GitHub: those assigned to you in the repositories you track (plan GH8), read in the sync process
// after the pull requests.

import { isObject } from "@moonvane/core/json-file";
import { ask, type Json } from "./ask.js";
import type { IssueRow } from "./protocol.js";

/** What a read brought. `missing`: what was left out, and why. */
export type IssuesRead = { issues: IssueRow[]; missing: string[] };

const PAGE = 100;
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

const inside = (v: unknown): Json => (isObject(v) ? v : {});
const text = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new Error(`GitHub sent an issue without ${what}`);
  return v;
};
const count = (v: unknown, what: string): number => {
  if (typeof v !== "number") throw new Error(`GitHub sent an issue without ${what}`);
  return v;
};
const listIn = (v: unknown): Json[] => {
  const { nodes } = inside(v);
  return Array.isArray(nodes) ? nodes.filter(isObject) : [];
};

/** GitHub has one category for both of its statuses for work under way, so their names tell them apart. */
const IN_REVIEW = "In review";

/**
 * What its status asks of you. Without one it goes by the open pull requests that close it, which is how GitHub moves
 * a status by itself: a draft means under way, and one that is ready means in review.
 */
function stateOf(issue: Json): Pick<IssueRow, "state" | "category"> {
  if (isObject(issue.status)) {
    const state = text(issue.status.name, "its status");
    if (inside(issue.status.category).key !== "started") return { state, category: "proposed" };
    return { state, category: state === IN_REVIEW ? "resolved" : "inProgress" };
  }
  const pulls = listIn(issue.closedByPullRequestsReferences).filter((p) => p.state === "OPEN");
  const category = pulls.length === 0 ? "proposed" : pulls.some((p) => p.isDraft === false) ? "resolved" : "inProgress";
  return { state: "Open", category };
}

/** One issue, checked here where it enters. */
function rowOf(issue: Json): IssueRow {
  const repository = inside(issue.repository);
  const { title: milestone } = inside(issue.milestone);
  const { name: type } = inside(issue.issueType);
  return {
    host: "github",
    organization: text(inside(repository.owner).login, "its owner"),
    repository: text(repository.name, "its repository"),
    repositoryId: String(count(repository.databaseId, "its repository")),
    id: count(issue.number, "its number"),
    type: typeof type === "string" ? type : "Issue",
    title: text(issue.title, "a title"),
    ...stateOf(issue),
    milestone: typeof milestone === "string" ? milestone : null,
    changed: text(issue.updatedAt, "a date"),
    url: text(issue.url, "an address"),
  };
}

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
