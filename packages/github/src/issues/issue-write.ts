// Writing to issues (plan GH11, decision 0059): a comment, a status, the title, the text, who has it and its milestone.
// The only module that does, and only for what you approved on the sheet that shows it. No Electron import: callers pass `fetch` in.

import { loginsOf } from "@moonvane/pulls/protocol";
import { answerOf, ask, type Json, Offline, post, RateLimited, reasonsOf } from "../api/ask.js";
import type { ChangeTry, CommentTries, IssueChange, IssueKey, IssueSent } from "../protocol.js";
import { assignableIn, milestonesIn } from "./issue-names.js";
import { CAN, DUPLICATE_OF, goesOf, STATUSES, type Status } from "./issue-statuses.js";
import { inside, listIn, NEAR, nearOf, peopleIn, sprintOf, text } from "./issues.js";

const COMMENTS = "comments(last: 100) { nodes { fullDatabaseId body author { login } } }";

const DISCUSSION = `query ($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { issue(number: $number) { id ${COMMENTS} } }
}`;

const TO_CHANGE = `query ($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) { ${STATUSES} issue(number: $number) {
    id ${NEAR} ${CAN} stateReason body milestone { title } assignees(first: 20) { nodes { id } } ${COMMENTS}
  } }
}`;

const ISSUE_ID = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { issue(number: $number) { id } }
}`;

const NOW = "issue { updatedAt }";
const COMMENT = `mutation ($id: ID!, $body: String!) {
  done: addComment(input: { subjectId: $id, body: $body }) { issue: subject { ... on Issue { updatedAt } } }
}`;
const SET_STATUS = `mutation ($id: ID!, $status: ID!, $of: ID) {
  done: setIssueStatus(input: { issueId: $id, statusId: $status, duplicateIssueId: $of }) { ${NOW} }
}`;
const CLOSE = `mutation ($id: ID!, $reason: IssueClosedStateReason!, $of: ID) {
  done: closeIssue(input: { issueId: $id, stateReason: $reason, duplicateIssueId: $of }) { ${NOW} }
}`;
const REOPEN = `mutation ($id: ID!) { done: reopenIssue(input: { issueId: $id }) { ${NOW} } }`;
const SET_TITLE = `mutation ($id: ID!, $to: String!) { done: updateIssue(input: { id: $id, title: $to }) { ${NOW} } }`;
const SET_BODY = `mutation ($id: ID!, $to: String!) { done: updateIssue(input: { id: $id, body: $to }) { ${NOW} } }`;

const SET_PEOPLE = `mutation ($id: ID!, $people: [ID!]!) {
  done: updateIssue(input: { id: $id, assigneeIds: $people }) { ${NOW} }
}`;
// Without one, null takes it out of the one it is in.
const SET_MILESTONE = `mutation ($id: ID!, $milestone: ID) {
  done: updateIssue(input: { id: $id, milestoneId: $milestone }) { ${NOW} }
}`;

type Refused = Extract<IssueSent, { state: "refused" }>;
/** No answer came, so it may have arrived. */
type Unsure = { state: "unsure"; error: string };
const refused = (error: string, mayNot: Refused["mayNot"] = null): Refused => ({ state: "refused", error, mayNot });
const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

const MAY_NOT = new Set(["FORBIDDEN", "INSUFFICIENT_SCOPES"]);

/** Sends one change. Throws when it can't have arrived: without network, or when GitHub asks MoonVane to wait. */
export async function sendChange(
  mutation: string,
  variables: Json,
  token: string,
  get: typeof fetch,
): Promise<IssueSent | Unsure> {
  const unsure = (err: unknown): Unsure => ({ state: "unsure", error: reason(err) });
  let res: Response;
  try {
    res = await post(mutation, variables, token, get);
  } catch (err) {
    if (err instanceof Offline) throw err;
    return unsure(err);
  }
  // A gateway that gave up says nothing about whether the change got through.
  if (res.status >= 500) return unsure(`GitHub answered ${res.status}`);
  const answer = await answerOf(res).catch((err: unknown) => {
    if (err instanceof RateLimited) throw err;
    return res.ok ? unsure(err) : refused(reason(err));
  });
  if ("state" in answer) return answer;
  return cameOf(answer.data, answer.errors);
}

function cameOf(data: unknown, errors: readonly Json[]): IssueSent | Unsure {
  const why = reasonsOf(errors).join(" ");
  if (errors.some((e) => MAY_NOT.has(String(e.type)))) return refused(why, "item");
  if (errors.some((e) => typeof e.type === "string")) return refused(why);
  const { done } = inside(data);
  // An error of no type is GitHub's own trouble, which can come after the change was made.
  if (why || !done) return { state: "unsure", error: why || "GitHub didn't say what came of it" };
  const { updatedAt, number } = inside(inside(done).issue);
  const at = Date.parse(String(updatedAt));
  return { state: "sent", ...(!Number.isNaN(at) && { rev: at }), ...(typeof number === "number" && { number }) };
}

const whereOf = ({ organization, id }: IssueKey) => {
  const [owner, name] = organization.split("/");
  return { owner, name, number: id };
};

/** What is asked of an issue before anything is sent to it, and who asks. */
async function readFor(query: string, key: IssueKey, token: string, get: typeof fetch) {
  const { data, missing } = await ask(query, whereOf(key), token, get);
  const repository = inside(data.repository);
  if (!repository.issue) throw new Error(missing.join(" ") || `GitHub has no issue #${key.id}`);
  const issue = inside(repository.issue);
  return { repository, issue, me: text(inside(data.viewer).login, "who you are"), id: text(issue.id, "its id") };
}

/** The words, since GitHub keeps the line ends of whoever wrote them. */
const lines = (written: unknown) => String(written ?? "").replace(/\r\n/g, "\n");
const same = (a: string, b: string) => lines(a).trim() === lines(b).trim();

const newestIn = (issue: Json) => Math.max(0, ...listIn(issue.comments).map((c) => Number(c.fullDatabaseId)));

/** Which of the tries is in the discussion now, if any. */
const arrivedOf = (issue: Json, { tries, after }: CommentTries) =>
  tries.find(({ html, you }) =>
    listIn(issue.comments).some(
      (c) => Number(c.fullDatabaseId) > after && inside(c.author).login === you && same(String(c.body), html),
    ),
  );

/** What came of a comment. `arrived`: an earlier text of it did, so this one wasn't sent. */
export type Commented = IssueSent | { state: "arrived" } | (Unsure & { before: CommentTries });

/**
 * Adds a comment to an issue's discussion as you, once. When no answer comes it is looked for, and `before`, from tries
 * that ended unsure, is looked for before anything is sent: a comment sent twice would tell people twice. Throws when
 * the discussion can't be read first; then nothing more was sent.
 */
export async function commentOn(
  key: IssueKey,
  words: string,
  before: CommentTries | null,
  token: string,
  get: typeof fetch,
): Promise<Commented> {
  const { issue, me, id } = await readFor(DISCUSSION, key, token, get);
  const body = words.trim();
  const earlier = before && arrivedOf(issue, before);
  if (earlier) return { state: same(earlier.html, body) && earlier.you === me ? "sent" : "arrived" };
  const now = { html: body, you: me };
  const sending = { tries: [now, ...(before?.tries ?? [])], after: before?.after ?? newestIn(issue) };
  const sent = await sendChange(COMMENT, { id, body }, token, get);
  if (sent.state !== "unsure") return sent;
  const arrived = await readFor(DISCUSSION, key, token, get).then(
    (read) => arrivedOf(read.issue, sending) === now,
    () => false,
  );
  return arrived ? { state: "sent" } : { ...sent, before: sending };
}

/** What the issue has where a change sets it. */
function hasNow(issue: Json, what: string, me: string): string {
  if (what === "state") return nearOf(issue, me).state;
  if (what === "title") return text(issue.title, "a title");
  if (what === "sprint") return sprintOf(issue);
  if (what === "assigned") return loginsOf(peopleIn(issue, me));
  if (what !== "description") throw new Error(`An issue on GitHub has no ${what} to change`);
  const body = lines(issue.body);
  return body.trim() === "" ? "" : body;
}

const CLOSED_AS: Record<string, string> = {
  COMPLETED: "Completed",
  NOT_PLANNED: "Not planned",
  DUPLICATE: "Duplicate",
};

/** Whether the issue is at `value`. One without a status shows only that it is closed, while you closed it with a reason. */
const isAt = (issue: Json, { what }: IssueChange, me: string, value: string) =>
  hasNow(issue, what, me) === value ||
  (what === "state" && issue.state === "CLOSED" && CLOSED_AS[String(issue.stateReason)] === value);

/** The id of the issue that `named` is: a number, with its repository when that is another, or an address on GitHub. */
async function otherId(named: string, key: IssueKey, token: string, get: typeof fetch): Promise<string | Refused> {
  const found = /^(?:https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/|([\w.-]+\/[\w.-]+)?#)?(\d+)$/.exec(
    named.trim(),
  );
  if (!found) return refused(`“${named}” names no issue. Write its number, such as #12.`);
  const other = { organization: found[1] ?? found[2] ?? key.organization, id: Number(found[3]) };
  if (other.organization === key.organization && other.id === key.id)
    return refused("An issue can't be a duplicate of itself.");
  const { data } = await ask(ISSUE_ID, whereOf(other), token, get);
  const { id } = inside(inside(data.repository).issue);
  return typeof id === "string" ? id : refused(`There is no issue #${other.id} in ${other.organization}.`);
}

type Request = [mutation: string, variables: Json];

/** What is sent to give the issue `status`. */
async function toStatus(
  status: Status | undefined,
  { to, filled }: IssueChange,
  key: IssueKey,
  token: string,
  get: typeof fetch,
): Promise<Request | Refused> {
  const send = status?.send;
  if (!status || !send) return refused(`You can't give #${key.id} the status ${to} any more.`);
  if (send === "reopen") return [REOPEN, {}];
  const named = status.asks ? (filled.find((f) => f.field === DUPLICATE_OF)?.value ?? "") : null;
  const of = named === null ? null : await otherId(named, key, token, get);
  if (of !== null && typeof of !== "string") return of;
  return "status" in send ? [SET_STATUS, { status: send.status, of }] : [CLOSE, { reason: send.close, of }];
}

/** What is sent so that those with the logins in `to` have the issue, and nobody else. */
async function toPeople(
  { to }: IssueChange,
  issue: Json,
  key: IssueKey,
  token: string,
  get: typeof fetch,
): Promise<Request | Refused> {
  const wanted = to.split(", ").filter(Boolean);
  const has = listIn(issue.assignees);
  // Someone who has it already may have left the repository, and stays.
  const others = wanted.some((login) => !has.some((one) => one.login === login));
  const { all } = others ? await assignableIn(key, token, get) : { all: [] };
  const ids = new Map([...all, ...has].map((one) => [one.login, one.id]));
  const gone = wanted.filter((login) => !ids.has(login));
  if (gone.length > 0) return refused(`${gone.join(" and ")} can't have issues in ${key.organization}.`);
  return [SET_PEOPLE, { people: wanted.map((login) => ids.get(login)) }];
}

/** What is sent to put the issue in the milestone whose path is `to`, or in none for the repository's name alone. */
async function toMilestone(
  { to }: IssueChange,
  key: IssueKey,
  token: string,
  get: typeof fetch,
): Promise<Request | Refused> {
  const title = to.split("\\").slice(1).join("\\");
  if (title === "") return [SET_MILESTONE, { milestone: null }];
  const found = (await milestonesIn(key, token, get)).find((one) => one.title === title);
  return found
    ? [SET_MILESTONE, { milestone: found.id }]
    : refused(`${key.organization} has no open milestone ${title}.`);
}

/** The request that makes the change. */
function requestFor(
  key: IssueKey,
  wanted: IssueChange,
  { repository, issue, me }: Awaited<ReturnType<typeof readFor>>,
  token: string,
  get: typeof fetch,
): Request | Promise<Request | Refused> {
  const { what, to } = wanted;
  switch (what) {
    case "state": {
      const status = goesOf(repository, issue, me).find((s) => s.name === to);
      return toStatus(status, wanted, key, token, get);
    }
    case "assigned":
      return toPeople(wanted, issue, key, token, get);
    case "sprint":
      return toMilestone(wanted, key, token, get);
    default:
      return [what === "title" ? SET_TITLE : SET_BODY, { to }];
  }
}

const isSame = (a: IssueChange, b: IssueChange) =>
  a.what === b.what &&
  a.to === b.to &&
  a.comment?.text === b.comment?.text &&
  // Another issue that it is a duplicate of is another change.
  JSON.stringify(a.filled) === JSON.stringify(b.filled);

/**
 * What came of a change. `tries` are to be given to the next one, so that nothing is sent twice. `made`: the change is
 * there, at that revision when GitHub said, and only its comment isn't.
 */
export type Changed = { tries: ChangeTry[]; made?: { rev?: number } } & (
  | IssueSent
  | Unsure
  /** Someone changed it first, to `now`. Nothing was sent. */
  | { state: "changed"; now: string }
);

const CALLED: Record<string, string> = {
  state: "status",
  title: "title",
  description: "description",
  sprint: "milestone",
};

/** Adds the comment that goes with a change that is made, unless a try of it is there. */
async function commentWith(
  key: IssueKey,
  { change: { what, comment }, after }: ChangeTry,
  you: string,
  tries: ChangeTry[],
  made: { rev?: number },
  token: string,
  get: typeof fetch,
): Promise<Changed | null> {
  if (!comment) return null;
  const { text: words } = comment;
  const done = what === "assigned" ? "Who has it is changed" : `The ${CALLED[what]} is changed`;
  const said = await commentOn(key, words, { tries: [{ html: words, you }], after }, token, get).catch((err: unknown) =>
    refused(reason(err)),
  );
  // Without what you may not do: that would say the change was refused too.
  if (said.state === "refused") return { ...refused(`${done}, but not commented on: ${said.error}`), tries, made };
  if (said.state === "unsure")
    return { state: "unsure", error: `${done}, and the comment may have arrived: ${said.error}`, tries, made };
  return said.state === "sent" ? { ...said, tries: [] } : null;
}

/** Sends the change itself, to the issue as it was just read; `issue` is at `wanted.from`. */
async function makeChange(
  key: IssueKey,
  wanted: IssueChange,
  read: Awaited<ReturnType<typeof readFor>>,
  token: string,
  get: typeof fetch,
): Promise<IssueSent | Unsure> {
  const request = await requestFor(key, wanted, read, token, get);
  if ("state" in request) return request;
  const sent = await sendChange(request[0], { id: read.id, ...request[1] }, token, get);
  return sent.state === "unsure" && (await isMade(key, wanted, token, get)) ? { state: "sent" } : sent;
}

/**
 * Gives an issue another status, title, text, milestone or other people, and then the comment that goes with it, as you. GitHub takes a change
 * whatever the issue is by then, so it is read again right before, and nothing is sent when what you change is another
 * than you saw. `before`: the tries that may have arrived. Throws when it can't be read first; then nothing was sent.
 */
export async function changeIssue(
  key: IssueKey,
  wanted: IssueChange,
  before: ChangeTry[],
  token: string,
  get: typeof fetch,
): Promise<Changed> {
  const read = await readFor(TO_CHANGE, key, token, get);
  const at = (value: string) => isAt(read.issue, wanted, read.me, value);
  const earlier = at(wanted.to) ? before.find((t) => isSame(t.change, wanted)) : undefined;
  if (!earlier && !at(wanted.from))
    return { state: "changed", now: hasNow(read.issue, wanted.what, read.me), tries: [] };
  const tried = earlier ?? { change: wanted, after: newestIn(read.issue) };
  const sent: IssueSent | Unsure = earlier ? { state: "sent" } : await makeChange(key, wanted, read, token, get);
  if (sent.state === "refused") return { ...sent, tries: before };
  const tries = [tried, ...before];
  if (sent.state === "unsure") return { ...sent, tries };
  const made = sent.rev === undefined ? {} : { rev: sent.rev };
  return (await commentWith(key, tried, read.me, tries, made, token, get)) ?? { ...sent, tries: [] };
}

/** Whether a change that got no answer is there. */
const isMade = (key: IssueKey, wanted: IssueChange, token: string, get: typeof fetch) =>
  readFor(TO_CHANGE, key, token, get).then(
    ({ issue, me }) => isAt(issue, wanted, me, wanted.to),
    () => false,
  );
