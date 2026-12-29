// One issue as its page shows it (plan GH8): its text, discussion, sub-issues and pull requests. Read when it is opened.

import { ask, type Json } from "../api/ask.js";
import type { IssueDetails, IssueKey, IssueText } from "../protocol.js";
import { CAN, goesOf, STATUSES } from "./issue-statuses.js";
import { count, inside, listIn, NEAR, nearOf, peopleIn, personOf, repositoryOf, sprintOf, text } from "./issues.js";

/** The most pull requests that show, those linked last. */
const PULLS = 10;

const COMMENTS = `pageInfo { hasNextPage endCursor }
  nodes { fullDatabaseId body createdAt lastEditedAt author { login ... on User { name } } }`;

const READ = `query ($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { ${STATUSES} issue(number: $number) {
    ${NEAR} ${CAN}
    body url createdAt updatedAt
    author { login ... on User { name } }
    milestone { title } viewerCanAssign viewerCanSetMilestone
    parent { ${NEAR} }
    subIssues(first: 100) { nodes { ${NEAR} } }
    comments(first: 100) { ${COMMENTS} }
    linkedBranches(first: 20) { nodes { ref { name } } }
    pulls: closedByPullRequestsReferences(last: ${PULLS}, includeClosedPrs: true) {
      totalCount
      nodes {
        number title url state headRefOid
        repository { databaseId name owner { login } }
        reviewRequests(first: 1) { totalCount }
        latestOpinionatedReviews(first: 100) { nodes { state } }
      }
    }
  } }
}`;

const MORE = `query ($owner: String!, $name: String!, $number: Int!, $after: String!) {
  repository(owner: $owner, name: $name) { issue(number: $number) {
    comments(first: 100, after: $after) { ${COMMENTS} }
  } }
}`;

// What is written on github.com has Windows' line ends, and a field you edit it in has not.
const markdown = (written: string): IssueText => ({ format: "markdown", text: written.replace(/\r\n/g, "\n") });

const STATUS = { OPEN: "active", MERGED: "merged", CLOSED: "closed" } as const;

function pullOf(pull: Json): IssueDetails["pulls"][number] {
  const { databaseId, name, owner } = inside(pull.repository);
  const reviews = listIn(pull.latestOpinionatedReviews);
  const asked = count(inside(pull.reviewRequests).totalCount, "its pull request's reviewers");
  const status = STATUS[String(pull.state) as keyof typeof STATUS];
  if (!status) throw new Error(`GitHub sent a pull request that is ${String(pull.state)}`);
  return {
    id: count(pull.number, "its pull request's number"),
    repositoryId: String(count(databaseId, "its pull request's repository")),
    repository: text(name, "its pull request's repository"),
    project: text(inside(owner).login, "its pull request's owner"),
    title: text(pull.title, "its pull request's title"),
    status,
    head: text(pull.headRefOid, "its pull request's commit"),
    approvals: reviews.filter((r) => r.state === "APPROVED").length,
    reviewers: reviews.length + asked,
    url: text(pull.url, "its pull request's address"),
  };
}

const commentOf = (comment: Json, me: string): IssueDetails["comments"][number] => ({
  // Newer ones are past what `databaseId` holds.
  id: Number(text(comment.fullDatabaseId, "a comment's number")),
  author: personOf(comment.author, me),
  text: markdown(text(comment.body, "a comment's text")),
  created: text(comment.createdAt, "a comment's date"),
  edited: typeof comment.lastEditedAt === "string",
});

/** GitHub answered that there is no such issue, or none you may see. */
export class NotThere extends Error {}

/** The issue with everything its page shows; it rejects with GitHub's own words when it can't be read. */
export async function readIssue(
  { organization, id }: IssueKey,
  token: string,
  get: typeof fetch,
): Promise<IssueDetails> {
  const [owner, name] = organization.split("/");
  const at = { owner, name, number: id };
  const { data, missing } = await ask(READ, at, token, get);
  const repository = inside(data.repository);
  const { issue } = repository;
  if (typeof issue !== "object" || issue === null)
    throw new NotThere(missing.join(" ") || `GitHub has no issue #${id}`);
  const its = inside(issue);
  const me = text(inside(data.viewer).login, "who you are");
  const said = listIn(its.comments);
  let page = inside(inside(its.comments).pageInfo);
  while (page.hasNextPage === true) {
    const more = await ask(MORE, { ...at, after: page.endCursor }, token, get);
    const { comments } = inside(inside(more.data.repository).issue);
    // Without this a page that didn't come would look like the last one.
    if (comments === undefined) throw new Error(more.missing.join(" ") || "GitHub sent only some of the discussion");
    said.push(...listIn(comments));
    page = inside(inside(comments).pageInfo);
  }
  const body = text(its.body, "its text");
  const pulls = listIn(its.pulls).map(pullOf);
  const goes = goesOf(repository, its, me).map(({ send: _, ...status }) => status);
  return {
    ...nearOf(its, me),
    ...repositoryOf(its),
    rev: Date.parse(text(its.updatedAt, "a date")),
    sprint: sprintOf(its),
    createdBy: personOf(its.author, me),
    description: body.trim() === "" ? null : markdown(body),
    ...{ criteria: null, steps: null, severity: null, foundIn: null, remaining: null },
    related: {
      parent: its.parent === null ? null : { ...nearOf(inside(its.parent), me), criteria: null },
      children: listIn(its.subIssues).map((one) => nearOf(one, me)),
    },
    comments: said.map((comment) => commentOf(comment, me)),
    branches: listIn(its.linkedBranches).flatMap(({ ref }) => {
      const branch = inside(ref).name;
      return typeof branch === "string" ? [branch] : [];
    }),
    pulls,
    morePulls: count(inside(its.pulls).totalCount, "how many pull requests it has") - pulls.length,
    attachments: [],
    failed: null,
    goes,
    people: peopleIn(its, me),
    gives: [
      ...(its.viewerCanAssign === true ? (["assigned"] as const) : []),
      ...(its.viewerCanSetMilestone === true ? (["sprint"] as const) : []),
    ],
    // Someone who sorts issues can close one they may not edit.
    ...(its.viewerCanUpdate !== true && { readOnly: goes.length > 1 ? "text" : "changes" }),
    url: text(its.url, "an address"),
  };
}
