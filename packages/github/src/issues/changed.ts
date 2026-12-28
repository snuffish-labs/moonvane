// Your issues that changed since a time, closed ones too, for the stand-up (plan GH9). An issue closed as not planned or
// a duplicate is no work done, so it is left out.

import { ask, type Json } from "../api/ask.js";
import type { ChangedIssue } from "../protocol.js";
import { inside, listIn, nearOf, PAGE, repositoryOf, sprintOf, text } from "./issues.js";

const CHANGED = `query ($search: String!, $after: String) {
  viewer { login }
  search(type: ISSUE, query: $search, first: ${PAGE}, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on Issue {
      number title state stateReason url updatedAt closedAt
      repository { databaseId name owner { login } }
      milestone { title }
      issueType { name }
      status { name category { key } }
      closedByPullRequestsReferences(first: 10) { nodes { state isDraft } }
      assignees(first: 20) { nodes { login name } }
      timelineItems(last: 1, itemTypes: [CLOSED_EVENT]) { nodes { ... on ClosedEvent { actor { login } } } }
    } }
  }
}`;

const CUT = new Set<unknown>(["NOT_PLANNED", "DUPLICATE"]);

const isClosed = (issue: Json) => issue.state === "CLOSED";

/** When it was closed, and whether you did it. */
function closing(issue: Json, me: string): Pick<ChangedIssue, "stateChanged" | "stateBy"> {
  if (!isClosed(issue)) return {};
  const { login } = inside(listIn(issue.timelineItems)[0]?.actor);
  return {
    stateChanged: text(issue.closedAt, "when it was closed"),
    ...(typeof login === "string" && { stateBy: login === me ? "you" : "other" }),
  };
}

/** `missing`: what GitHub left out, and why. */
export async function readChanged(
  since: Date,
  tracked: readonly string[],
  token: string,
  get: typeof fetch,
): Promise<{ issues: ChangedIssue[]; missing: string[] }> {
  const issues: ChangedIssue[] = [];
  const missing = new Set<string>();
  let after: string | null = null;
  while (tracked.length > 0) {
    const at = since.toISOString().replace(/\.\d+Z$/, "Z");
    const search = `is:issue archived:false assignee:@me updated:>=${at} sort:updated-desc`;
    const answer = await ask(CHANGED, { search, after }, token, get);
    for (const why of answer.missing) missing.add(why);
    const me = text(inside(answer.data.viewer).login, "who you are");
    const found = inside(answer.data.search);
    for (const issue of listIn(found)) {
      if (!tracked.includes(String(inside(issue.repository).databaseId))) continue;
      if (isClosed(issue) && CUT.has(issue.stateReason)) continue;
      issues.push({
        ...nearOf(issue, me),
        project: repositoryOf(issue).project,
        sprint: sprintOf(issue),
        changed: text(issue.updatedAt, "a date"),
        url: text(issue.url, "an address"),
        ...closing(issue, me),
      });
    }
    const { hasNextPage, endCursor } = inside(found.pageInfo);
    if (hasNextPage !== true) break;
    after = text(endCursor, "a next page");
  }
  return { issues, missing: [...missing] };
}
