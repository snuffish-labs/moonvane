// The open pull requests on GitHub that you wrote, that ask you or a team of yours, or that you reviewed, in the
// repositories you track (plan GH2). GitHub finds them across all repositories, so the others are left out here, before
// the slow part is read.

import { isObject } from "@moonvane/core/json-file";
import { type GroupedPull, isBranchName } from "@moonvane/pulls";
import {
  type Checks,
  type HowToMerge,
  MERGE_WAYS,
  type Policy,
  type PullComments,
  type Reviewer,
  type Vote,
} from "@moonvane/pulls/protocol";
import { ask, type Json } from "../api/ask.js";
import { commit, count, inside, loginOf, nodes, personOf, text } from "../api/parts.js";
import { pagesOf } from "../api/rest.js";
import { latePushes } from "./late-push.js";

/** What a read brought. `tracked`: the ids of the repositories it covers. `missing`: what was left out, and why. */
export type PullsRead = { tracked: string[]; pulls: GroupedPull[]; missing: string[] };

/** Results per page of a search, and pull requests per read of their details: more at once and GitHub may give up. */
const PAGE = 100;
const DETAILS = 20;
/** Past these a search finds nothing more. */
const FOUND_MOST = 1000;

const FIND = `query ($search: String!, $after: String) {
  search(type: ISSUE, query: $search, first: ${PAGE}, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { id repository { databaseId } } }
  }
}`;

/** `review-requested` counts a request to a team you are in. */
const REQUESTED = "review-requested:@me";
const SEARCHES = ["author:@me", REQUESTED, "reviewed-by:@me"];

const PULLS = `query ($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
      id number title body url createdAt isDraft mergeable state reviewDecision
      headRefName headRefOid baseRefName isCrossRepository headRepository { nameWithOwner } additions deletions changedFiles
      author { login ... on User { name } }
      repository {
        databaseId name owner { login }
        squashMergeAllowed mergeCommitAllowed rebaseMergeAllowed viewerDefaultMergeMethod deleteBranchOnMerge
        viewerPermission
      }
      isMergeQueueEnabled mergeQueueEntry { position }
      timelineItems(last: 1, itemTypes: [
        ADDED_TO_MERGE_QUEUE_EVENT REMOVED_FROM_MERGE_QUEUE_EVENT PULL_REQUEST_COMMIT HEAD_REF_FORCE_PUSHED_EVENT
      ]) { nodes { __typename ... on RemovedFromMergeQueueEvent { reason } } }
      labels(first: 50) { nodes { name } }
      closingIssuesReferences(first: 50) { nodes { number title url } }
      reviewRequests(first: 100) {
        nodes { asCodeOwner requestedReviewer { ... on User { login name } ... on Team { combinedSlug name } } }
      }
      latestReviews(first: 100) { nodes { state commit { oid } author { __typename login ... on User { name } } } }
      latestOpinionatedReviews(first: 100) { nodes { state submittedAt commit { oid } author { login } } }
      reviewThreads(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          isResolved
          first: comments(first: 1) { nodes { state author { login } } }
          last: comments(last: 10) { nodes { state author { login } body } }
        }
      }
      commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 100) { pageInfo { hasNextPage } nodes {
        __typename
        ... on CheckRun { id name status conclusion detailsUrl }
        ... on StatusContext { id context state }
      } } } } } }
    }
  }
}`;

function branch(v: unknown): string {
  const name = text(v, "a branch");
  if (!isBranchName(name)) throw new Error(`GitHub sent a branch name git doesn't take: ${JSON.stringify(name)}`);
  return name;
}

/** Text that is safe as one folder name: the clones folder joins the owner into a path. */
function owner(v: unknown): string {
  const name = text(v, "an owner");
  if (!/^\w[\w-]*$/.test(name)) throw new Error(`GitHub sent an owner's name that isn't one: ${JSON.stringify(name)}`);
  return name;
}

const VOTES: Record<string, Vote> = { APPROVED: 10, CHANGES_REQUESTED: -5 };

/** Those asked and not answered yet, a team by its `owner/team`, then those who reviewed. */
function reviewersOf(pull: Json): Reviewer[] {
  const asked = nodes(pull.reviewRequests).flatMap(({ requestedReviewer, asCodeOwner }): Reviewer[] => {
    // GitHub names nobody for a team you may not see.
    if (!isObject(requestedReviewer)) return [];
    const { combinedSlug, login, name } = requestedReviewer;
    const id = typeof combinedSlug === "string" ? combinedSlug : login;
    if (typeof id !== "string") return [];
    return [{ id, name: typeof name === "string" && name ? name : id, vote: 0, required: asCodeOwner === true }];
  });
  // A comment after an approval leaves the approval standing, and only this list says so.
  const stands = new Map(nodes(pull.latestOpinionatedReviews).map((r) => [loginOf(r.author), r.state]));
  // Answering in a thread makes a review too, also of whoever wrote it.
  const reviewed = nodes(pull.latestReviews)
    .filter(({ author }) => loginOf(author) !== loginOf(pull.author))
    .map(({ author }): Reviewer => {
      const person = personOf(author);
      const vote = VOTES[String(stands.get(person.id))];
      return {
        ...person,
        ...{ vote: vote ?? 0, required: false, ...(vote === undefined && { declined: true }) },
        ...(inside(author).__typename === "Bot" && { bot: true }),
      };
    })
    .filter((r) => !asked.some((a) => a.id === r.id));
  return [...asked, ...reviewed];
}

/** A check's word for where it stands; one that was skipped or is neutral stops nothing. */
function stateOf(check: Json): Policy["state"] {
  if (check.__typename === "StatusContext") {
    if (check.state === "SUCCESS") return "passed";
    return check.state === "PENDING" || check.state === "EXPECTED" ? "running" : "failed";
  }
  if (check.status !== "COMPLETED") return "running";
  return ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(String(check.conclusion)) ? "passed" : "failed";
}

/** The GitHub Actions run and the job in it a check is of, which only its address has; none for another service's. */
function jobOf({ detailsUrl }: Json): Pick<Policy, "build" | "job"> {
  const [, run, job] =
    /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/job\/(\d+)/.exec(String(detailsUrl)) ?? [];
  return run === undefined || job === undefined ? {} : { build: Number(run), job: Number(job) };
}

/** GitHub's own word for all of them, also those past the ones in the list. */
const BUILDS: Record<string, "passed" | "failed" | "running"> = {
  SUCCESS: "passed",
  FAILURE: "failed",
  ERROR: "failed",
  PENDING: "running",
  EXPECTED: "running",
};

function checksOf(pull: Json): Checks {
  const last = inside(nodes(pull.commits)[0]?.commit);
  const rollup = inside(last.statusCheckRollup);
  const list = nodes(rollup.contexts).map((check): Policy => {
    const name = text(check.name ?? check.context, "a check");
    return {
      ...{ id: text(check.id, "a check"), name, about: "build", state: stateOf(check), blocking: false },
      ...jobOf(check),
    };
  });
  // Null when the branch asks for no review.
  if (typeof pull.reviewDecision === "string") {
    const state = pull.reviewDecision === "APPROVED" ? "passed" : "running";
    list.push({ id: "review", name: "The review it needs", about: "votes", state, blocking: true });
  }
  const needed = list.filter((p) => p.blocking);
  const policies = { passed: needed.filter((p) => p.state === "passed").length, required: needed.length };
  return { build: BUILDS[String(rollup.state)] ?? "none", policies, list };
}

function commentsOf(pull: Json, me: string): PullComments {
  // What you wrote in a review you haven't sent is yours alone, and nobody can have answered it.
  const sent = (comments: unknown) => nodes(comments).filter((c) => c.state !== "PENDING");
  const said = nodes(pull.reviewThreads).filter((t) => sent(t.first).length > 0);
  const threads = said.map((t) => {
    const last = sent(t.last).at(-1);
    return {
      resolved: t.isResolved === true,
      by: loginOf(nodes(t.first)[0]?.author),
      lastBy: loginOf(last?.author),
      said: typeof last?.body === "string" ? last.body : "",
    };
  });
  const own = loginOf(pull.author) === me;
  const mine = threads.filter((t) => t.by === me);
  const waiting = mine.filter((t) => !t.resolved && t.lastBy === me);
  return {
    open: threads.filter((t) => !t.resolved && !(own && t.by === me)).length,
    yours: {
      answered: mine.length - waiting.length,
      all: mine.length,
      ...(waiting[0] ? { unanswered: waiting[0].said } : {}),
    },
  };
}

/** Where it stands with its target's merge queue. */
function queueOf(pull: Json): HowToMerge["queue"] {
  if (isObject(pull.mergeQueueEntry))
    return { state: "in", place: count(pull.mergeQueueEntry.position, "a place in the merge queue") };
  if (pull.isMergeQueueEnabled !== true) return null;
  // The last thing that happened: nobody has put it back since, and it has no new push.
  const [last] = nodes(pull.timelineItems);
  if (last?.__typename !== "RemovedFromMergeQueueEvent") return { state: "out" };
  const { reason } = last;
  // The schema lists no reasons, so one that isn't known comes as GitHub wrote it.
  if (reason === "failed_checks") return { state: "thrown", why: "checks failed" };
  return {
    state: "thrown",
    why: typeof reason === "string" && reason ? reason.replaceAll("_", " ").toLowerCase() : null,
  };
}

/** The roles on GitHub without write access, which merging takes. */
const READS_ONLY = new Set<unknown>(["READ", "TRIAGE"]);

function mergingOf(pull: Json): HowToMerge {
  const repository = inside(pull.repository);
  const allowed = {
    squash: repository.squashMergeAllowed,
    merge: repository.mergeCommitAllowed,
    rebase: repository.rebaseMergeAllowed,
  };
  const ways = MERGE_WAYS.filter((way) => allowed[way] === true);
  const last = String(repository.viewerDefaultMergeMethod).toLowerCase();
  return {
    ways,
    first: ways.find((way) => way === last) ?? ways[0] ?? null,
    deletesBranch: repository.deleteBranchOnMerge === true,
    queue: queueOf(pull),
    // One that GitHub doesn't tell is offered: GitHub then says no itself.
    ...(READS_ONLY.has(repository.viewerPermission) && { cannot: true as const }),
  };
}

/** You: your login, the teams you are in, and the pull requests GitHub says ask you or one of those teams. */
type You = { me: string; teams: ReadonlySet<string>; asked: ReadonlySet<string> };

/** What it asks of you: which group it is in, and whether you or a team of yours is asked. */
function placeOf(
  pull: Json,
  author: string,
  head: string,
  { me, teams, asked: askYou }: You,
): Pick<GroupedPull, "group" | "askedAs"> {
  if (author === me) return { group: "yours", askedAs: null };
  const asked = nodes(pull.reviewRequests).map(({ requestedReviewer }) => inside(requestedReviewer));
  const review = nodes(pull.latestReviews).find((r) => loginOf(r.author) === me);
  const slugs = asked.flatMap(({ combinedSlug }) => (typeof combinedSlug === "string" ? [combinedSlug] : []));
  // A team above yours is asked with it, and isn't in your list.
  const team = askYou.has(text(pull.id, "a pull request")) ? (slugs.find((s) => teams.has(s)) ?? slugs[0]) : undefined;
  const askedYou = asked.some((a) => a.login === me);
  // GitHub drops the request once you review, also with only a comment, and brings it back when you are asked again.
  const waiting = askedYou || team !== undefined || !review;
  const askedAs = askedYou || !team ? me : team;
  if (waiting) return { group: "waiting", askedAs };
  return { group: inside(review?.commit).oid === head ? "reviewed" : "updated", askedAs };
}

/** The fork with its branch, a part of the address its fixes are pushed to; null once it is deleted. */
function forkOf(pull: Json): { fork?: string | null } {
  if (pull.isCrossRepository !== true) return {};
  const { nameWithOwner } = inside(pull.headRepository);
  if (nameWithOwner === undefined) return { fork: null };
  const name = text(nameWithOwner, "a fork");
  if (!/^\w[\w-]*\/[\w.-]+$/.test(name))
    throw new Error(`GitHub sent a fork's name that isn't one: ${JSON.stringify(name)}`);
  return { fork: name };
}

/** One pull request, checked here where it enters. */
function pullOf(pull: Json, you: You): GroupedPull {
  const repository = inside(pull.repository);
  const organization = owner(inside(repository.owner).login);
  const head = commit(pull.headRefOid);
  const author = personOf(pull.author);
  const reviewers = reviewersOf(pull);
  return {
    host: "github",
    organization,
    project: organization,
    projectId: organization,
    repository: text(repository.name, "a repository"),
    repositoryId: String(count(repository.databaseId, "a repository")),
    id: count(pull.number, "a pull request"),
    title: text(pull.title, "a title"),
    author,
    created: text(pull.createdAt, "a date"),
    draft: pull.isDraft === true,
    source: branch(pull.headRefName),
    ...forkOf(pull),
    target: branch(pull.baseRefName),
    head,
    conflicts: pull.mergeable === "CONFLICTING" ? true : pull.mergeable === "MERGEABLE" ? false : null,
    merging: mergingOf(pull),
    reviewers,
    checks: checksOf(pull),
    stats: {
      files: count(pull.changedFiles, "a size"),
      added: count(pull.additions, "a size"),
      removed: count(pull.deletions, "a size"),
    },
    comments: commentsOf(pull, you.me),
    tags: nodes(pull.labels).map((l) => text(l.name, "a label")),
    about: {
      description: text(pull.body, "a description"),
      workItems: nodes(pull.closingIssuesReferences).map((i) => ({
        id: count(i.number, "an issue"),
        title: text(i.title, "an issue"),
        url: text(i.url, "an issue"),
      })),
      titlesError: null,
    },
    url: text(pull.url, "an address"),
    me: you.me,
    ...placeOf(pull, author.id, head, you),
  };
}

/** Whether it has more checks or threads than one read takes. */
function isCut(pull: Json): boolean {
  const { statusCheckRollup } = inside(nodes(pull.commits)[0]?.commit);
  const lists = [pull.reviewThreads, inside(statusCheckRollup).contexts];
  return lists.some((list) => inside(inside(list).pageInfo).hasNextPage === true);
}

/** One pull request, or none when it can't be read, and what there is to say of it. */
function readOne(node: Json, you: You): { pull: GroupedPull | null; note: string | null } {
  try {
    const pull = pullOf(node, you);
    const { organization, repository, id } = pull;
    const cut = `${organization}/${repository} #${id} has over 100 checks or threads. MoonVane read 100.`;
    return { pull, note: isCut(node) ? cut : null };
  } catch (err) {
    // Anyone may open one, with a branch by any name, and it mustn't hold up the others.
    const why = err instanceof Error ? err.message : String(err);
    return { pull: null, note: `${String(node.url)} can't be read. ${why}` };
  }
}

/** The teams you are in, each as `owner/team`. */
async function teamsOf(token: string, get: typeof fetch): Promise<Set<string>> {
  const teams = new Set<string>();
  for await (const { items } of pagesOf("/user/teams", token, get))
    for (const team of items)
      teams.add(`${text(inside(team.organization).login, "a team")}/${text(team.slug, "a team")}`);
  return teams;
}

/** Which of the `tracked` repositories the sign-in reaches, asked by name, and what GitHub says of the others. */
async function reachable(tracked: Record<string, string>, token: string, get: typeof fetch) {
  const ids: string[] = [];
  const missing: string[] = [];
  const all = Object.entries(tracked);
  for (let i = 0; i < all.length; i += PAGE) {
    const some = all.slice(i, i + PAGE);
    const variables = Object.fromEntries(
      some.flatMap(([, name], n) => {
        const [owner, repository] = name.split("/");
        return [
          [`o${n}`, owner],
          [`r${n}`, repository],
        ];
      }),
    );
    const takes = some.map((_, n) => `$o${n}: String!, $r${n}: String!`).join(", ");
    const asks = some.map((_, n) => `at${n}: repository(owner: $o${n}, name: $r${n}) { databaseId }`).join("\n");
    const answer = await ask(`query (${takes}) {\n${asks}\n}`, variables, token, get);
    // GitHub says in its own words which of them it can't find or keeps back.
    missing.push(...answer.missing);
    for (const [n, [id, name]] of some.entries()) {
      const { databaseId } = inside(answer.data[`at${n}`]);
      if (String(databaseId) === id) ids.push(id);
      else if (databaseId !== undefined)
        missing.push(`${name} is another repository than the one you ticked. Tick it again in Settings › Accounts.`);
    }
  }
  return { ids, missing };
}

/** The ids of the open pull requests a search finds in the repositories with the ids `tracked`, every page. */
async function found(search: string, tracked: ReadonlySet<string>, token: string, get: typeof fetch) {
  const ids: string[] = [];
  const missing: string[] = [];
  let after: string | null = null;
  for (;;) {
    const answer = await ask(FIND, { search: `is:pr is:open archived:false ${search}`, after }, token, get);
    missing.push(...answer.missing);
    const { nodes: page, pageInfo, issueCount } = inside(answer.data.search);
    for (const node of nodes({ nodes: page })) {
      const { databaseId } = inside(node.repository);
      if (tracked.has(String(databaseId))) ids.push(text(node.id, "a pull request"));
    }
    const { hasNextPage, endCursor } = inside(pageInfo);
    if (hasNextPage !== true) {
      if (typeof issueCount === "number" && issueCount > FOUND_MOST)
        missing.push(`GitHub found ${issueCount} open pull requests with ${search}, and lists only ${FOUND_MOST}.`);
      return { ids, missing };
    }
    after = text(endCursor, "a page");
  }
}

/**
 * One read, newest first. `tracked` are the repositories you ticked, their names by id, and `me` your login. `opened`
 * are the ids of pull requests just opened, which GitHub's search finds only minutes later. It rejects when GitHub
 * can't be read at all.
 */
export async function readPulls(
  tracked: Record<string, string>,
  me: string,
  token: string,
  get: typeof fetch,
  opened: readonly string[] = [],
): Promise<PullsRead> {
  if (Object.keys(tracked).length === 0) return { tracked: [], pulls: [], missing: [] };
  const reached = await reachable(tracked, token, get);
  const ticked = new Set(reached.ids);
  const finds = [];
  // One at a time: GitHub limits those who ask many things at once.
  for (const search of SEARCHES) finds.push(await found(search, ticked, token, get));
  const searched = new Set(finds.flatMap((f) => f.ids));
  const ids = [...new Set([...searched, ...opened])];
  // The search asks for these, and one that it didn't find can be in a repository you don't track, or of another login.
  const isYours = (p: Json) => ticked.has(String(inside(p.repository).databaseId)) && loginOf(p.author) === me;
  const missing = [reached, ...finds].flatMap((f) => f.missing);
  const asked = new Set(finds[SEARCHES.indexOf(REQUESTED)]?.ids);
  const you = { me, asked, teams: asked.size > 0 ? await teamsOf(token, get) : new Set<string>() };
  const pulls: GroupedPull[] = [];
  for (let i = 0; i < ids.length; i += DETAILS) {
    const answer = await ask(PULLS, { ids: ids.slice(i, i + DETAILS) }, token, get);
    missing.push(...answer.missing);
    // The search lags: it still finds a pull request that was merged a moment ago.
    const open = nodes(answer.data).filter((p) => p.state === "OPEN" && (searched.has(String(p.id)) || isYours(p)));
    const late = await latePushes(open, me, token, get);
    for (const node of open) {
      const { pull, note } = readOne(node, you);
      if (pull) pulls.push({ ...pull, ...late.get(node.id) });
      if (note !== null) missing.push(note);
    }
  }
  pulls.sort((a, b) => b.created.localeCompare(a.created));
  return { tracked: reached.ids, pulls, missing: [...new Set(missing)] };
}
