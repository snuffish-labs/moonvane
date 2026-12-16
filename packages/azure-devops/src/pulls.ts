// The open pull requests where you, or a team you're in, review or where you are the author, across organizations
// (plan M3, R2). Azure DevOps lists pull requests per project, so this lists each organization's projects first, and
// filters each project's open ones here: its own reviewer filter matches only you by name, never a team of yours.

import type {
  Checks,
  Policy,
  Pull,
  PullStats,
  Reviewer,
  SyncFailure,
  SyncReply,
  SyncRequest,
  Vote,
} from "./protocol.js";
import { pullStats } from "./stats.js";

const API = "api-version=7.1";
const TIMEOUT_MS = 60_000;
const VOTES: readonly Vote[] = [10, 5, 0, -5, -10];

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new Error(`Azure DevOps sent ${what} without text`);
  return v;
};

async function getJson(url: string, auth: string, get: typeof fetch): Promise<Json> {
  // A stalled request would hold up every later sync, since main waits for each answer.
  const res = await get(url, {
    headers: { Authorization: auth, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // A refused sign-in comes back as a sign-in page with 203, not a 401.
  if (res.status === 401 || res.status === 203) throw new Error("Azure DevOps refused the sign-in");
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
  const data: unknown = await res.json();
  if (!isObject(data)) throw new Error(`Azure DevOps sent no object for ${new URL(url).pathname}`);
  return data;
}

async function list(url: string, auth: string, get: typeof fetch): Promise<Json[]> {
  const data = await getJson(url, auth, get);
  if (!Array.isArray(data.value)) throw new Error(`Azure DevOps sent no list for ${url}`);
  return data.value.filter(isObject);
}

function reviewerOf(r: Json): Reviewer {
  const vote = VOTES.find((v) => v === r.vote) ?? 0;
  return {
    id: text(r.id, "a reviewer"),
    name: text(r.displayName, "a reviewer"),
    vote,
    required: r.isRequired === true,
  };
}

/** Text that is safe as one folder name: the clones folder joins the organization and repository id into a path. */
function segment(v: unknown, what: string): string {
  const s = text(v, what);
  if (!/^\w[\w.-]*$/.test(s))
    throw new Error(`Azure DevOps sent ${what} that isn't a safe folder name: ${JSON.stringify(s)}`);
  return s;
}

/** A commit id, or null when there is none yet; it goes to git as an argument, so nothing else may pass. */
function commitOf(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || !/^[0-9a-f]{40,64}$/.test(v)) {
    throw new Error(`Azure DevOps sent a commit id that isn't one: ${JSON.stringify(v)}`);
  }
  return v;
}

/**
 * Whether `name` is a branch name git takes, by the rules `git check-ref-format --branch` applies: the source branch
 * goes into a fetch refspec, so a `:`, `..` or leading `-` could fetch something else or read as an option.
 */
function isBranchName(name: string): boolean {
  if (name === "" || name === "@" || name === "HEAD" || name.startsWith("-")) return false;
  if (name.startsWith("/") || name.endsWith("/") || name.endsWith(".")) return false;
  // Control characters and space, then ~ ^ : ? * [ and \, and the sequences .., // and @{.
  if ([...name].some((c) => c.charCodeAt(0) <= 0x20 || c.charCodeAt(0) === 0x7f)) return false;
  if (/[~^:?*[\\]|\.\.|\/\/|@\{/.test(name)) return false;
  return name.split("/").every((part) => !part.startsWith(".") && !part.endsWith(".lock"));
}

function branch(ref: unknown): string {
  const name = text(ref, "a branch").replace(/^refs\/heads\//, "");
  if (!isBranchName(name)) throw new Error(`Azure DevOps sent a branch name git doesn't take: ${JSON.stringify(name)}`);
  return name;
}

/** Azure DevOps' own id for the build policy type. */
const BUILD_POLICY = "0609b952-1397-4640-95ec-e00a01b2c241";

/** A policy's name: a build policy's own name when it has one, else its type's, as Azure DevOps shows them. */
function policyName(config: Json): string {
  const settings = isObject(config.settings) ? config.settings : {};
  const type = isObject(config.type) ? config.type : {};
  if (typeof settings.displayName === "string" && settings.displayName !== "") return settings.displayName;
  return typeof type.displayName === "string" ? type.displayName : "Policy";
}

/** Where a policy evaluation stands: approved passes, queued and running wait on a build, rejected and broken fail. */
const policyState = (status: unknown): Policy["state"] =>
  status === "approved" ? "passed" : status === "queued" || status === "running" ? "running" : "failed";

/** A pull request's checks from its policy evaluations. */
export function checksOf(evaluations: Json[]): Checks {
  const applying = evaluations
    .map((e) => ({ status: e.status, config: isObject(e.configuration) ? e.configuration : {} }))
    .filter((e) => e.status !== "notApplicable" && e.config.isEnabled !== false);
  const builds = applying
    .filter((e) => isObject(e.config.type) && e.config.type.id === BUILD_POLICY)
    .map((e) => e.status);
  const build =
    builds.length === 0
      ? "none"
      : builds.some((s) => s === "rejected" || s === "broken")
        ? "failed"
        : builds.some((s) => s === "queued" || s === "running")
          ? "running"
          : "passed";
  const blocking = applying.filter((e) => e.config.isBlocking === true);
  return {
    build,
    policies: { passed: blocking.filter((e) => e.status === "approved").length, required: blocking.length },
    list: applying.map((e) => ({
      name: policyName(e.config),
      state: policyState(e.status),
      blocking: e.config.isBlocking === true,
    })),
  };
}

/** One pull request's checks; a failure is kept on that pull request, so the others still come. */
async function pullChecks(base: string, projectId: string, id: number, auth: string, get: typeof fetch) {
  const artifact = encodeURIComponent(`vstfs:///CodeReview/CodeReviewId/${projectId}/${id}`);
  const url = `${base}/${encodeURIComponent(projectId)}/_apis/policy/evaluations?artifactId=${artifact}&api-version=7.1-preview.1`;
  try {
    return checksOf(await list(url, auth, get));
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** One pull request from Azure DevOps' answer, checked here where it enters; its checks come separately. */
export function pullOf(organization: string, p: Json): Omit<Pull, "checks" | "stats" | "me" | "askedAs"> {
  const repo = isObject(p.repository) ? p.repository : {};
  const project = isObject(repo.project) ? repo.project : {};
  const author = isObject(p.createdBy) ? p.createdBy : {};
  const head = isObject(p.lastMergeSourceCommit) ? p.lastMergeSourceCommit : {};
  if (typeof p.pullRequestId !== "number") throw new Error("Azure DevOps sent a pull request without an id");
  segment(organization, "an organization");
  const projectName = text(project.name, "a project");
  const repoName = text(repo.name, "a repository");
  const at = (s: string) => encodeURIComponent(s);
  return {
    organization,
    project: projectName,
    projectId: text(project.id, "a project"),
    repository: repoName,
    repositoryId: segment(repo.id, "a repository id"),
    id: p.pullRequestId,
    title: text(p.title, "a title"),
    author: { id: text(author.id, "an author"), name: text(author.displayName, "an author") },
    created: text(p.creationDate, "a date"),
    draft: p.isDraft === true,
    source: branch(p.sourceRefName),
    target: branch(p.targetRefName),
    // A pull request Azure DevOps hasn't merge-checked yet has no commit here.
    head: commitOf(head.commitId),
    reviewers: Array.isArray(p.reviewers) ? p.reviewers.filter(isObject).map(reviewerOf) : [],
    url: `https://dev.azure.com/${at(organization)}/${at(projectName)}/_git/${at(repoName)}/pullrequest/${p.pullRequestId}`,
  };
}

/**
 * How many descriptors go in one identities request. A descriptor is about 90 characters once encoded, and the
 * address must stay under IIS's 2048-character query limit.
 */
const DESCRIPTORS_PER_ASK = 15;
/** Pull requests per page when listing a project's open ones. */
const PAGE = 500;

/**
 * Who the sign-in is in `org`: its own identity id there (an organization backed by another directory knows a guest
 * by another id than the profile's), and the ids of every team and group it belongs to, since a pull request often
 * asks a team, not you, for a review. Only direct membership counts: expanded, it holds every broad group (Project
 * Valid Users, Contributors), and a PR that asks one of those isn't asking you. Without the PAT's Identity (Read) scope the groups can't be read: then only
 * pull requests that name you count, and the failure says so.
 */
async function whoIn(org: string, base: string, auth: string, get: typeof fetch) {
  const connection = await getJson(`${base}/_apis/connectionData`, auth, get);
  const user = isObject(connection.authenticatedUser) ? connection.authenticatedUser : {};
  const id = text(user.id, "your identity");
  const vssps = `https://vssps.dev.azure.com/${encodeURIComponent(org)}/_apis/identities`;
  try {
    const [self] = await list(
      `${vssps}?identityIds=${encodeURIComponent(id)}&queryMembership=Direct&${API}`,
      auth,
      get,
    );
    if (!self) throw new Error(`Azure DevOps doesn't know identity ${id}`);
    const memberOf = Array.isArray(self.memberOf) ? self.memberOf.filter((d) => typeof d === "string") : [];
    const groups: string[] = [];
    for (let i = 0; i < memberOf.length; i += DESCRIPTORS_PER_ASK) {
      const descriptors = memberOf
        .slice(i, i + DESCRIPTORS_PER_ASK)
        .map(encodeURIComponent)
        .join(",");
      for (const g of await list(`${vssps}?descriptors=${descriptors}&${API}`, auth, get)) {
        if (typeof g.id === "string") groups.push(g.id);
      }
    }
    return { id, groups, groupsError: null };
  } catch (err) {
    return { id, groups: [], groupsError: err instanceof Error ? err.message : String(err) };
  }
}

/** A project's open pull requests, every page. */
async function activePulls(at: string, auth: string, get: typeof fetch): Promise<Json[]> {
  const all: Json[] = [];
  for (let skip = 0; ; skip += PAGE) {
    const page = await list(`${at}?searchCriteria.status=active&$top=${PAGE}&$skip=${skip}&${API}`, auth, get);
    all.push(...page);
    if (page.length < PAGE) return all;
  }
}

const reviewerIds = (p: Json): string[] =>
  Array.isArray(p.reviewers)
    ? p.reviewers.filter(isObject).flatMap((r) => (typeof r.id === "string" ? [r.id] : []))
    : [];

/** Null for a pull request you wrote, the reviewer that asks you (you, else a team of yours), or undefined: not yours. */
function askOf(p: Json, me: string, groups: Set<string>): string | null | undefined {
  if (isObject(p.createdBy) && p.createdBy.id === me) return null;
  const ids = reviewerIds(p);
  return ids.includes(me) ? me : ids.find((r) => groups.has(r));
}

/**
 * The open pull requests in one organization that you wrote or that ask you, or a team you're in, for a review, each
 * once. `trace` gets what was found on the way, for main's log.
 */
async function organizationPulls(
  org: string,
  req: SyncRequest,
  get: typeof fetch,
  trace: string[],
  failures: SyncFailure[],
): Promise<Pull[]> {
  const base = `https://dev.azure.com/${encodeURIComponent(org)}`;
  const me = await whoIn(org, base, req.auth, get);
  trace.push(`${org}: signed in as ${me.id}, in ${me.groups.length} teams and groups`);
  if (me.groupsError) {
    failures.push({
      organization: org,
      error: `Couldn't read your teams, so PRs that ask only a team of yours are missing (${me.groupsError}). Give the token Identity (Read).`,
      partial: true,
    });
  }
  const groups = new Set(me.groups);
  const projects = await list(`${base}/_apis/projects?stateFilter=wellFormed&$top=1000&${API}`, req.auth, get);
  const found = new Map<string, { pull: Omit<Pull, "checks" | "stats">; projectId: string }>();
  let read = 0;
  for (const project of projects) {
    const projectId = text(project.id, "a project");
    const open = await activePulls(`${base}/${encodeURIComponent(projectId)}/_apis/git/pullrequests`, req.auth, get);
    read += open.length;
    for (const p of open) {
      const askedAs = askOf(p, me.id, groups);
      if (askedAs === undefined) continue;
      const pull = { ...pullOf(org, p), me: me.id, askedAs };
      found.set(`${pull.repository}/${pull.id}`, { pull, projectId });
    }
  }
  trace.push(`${org}: ${projects.length} projects, ${read} open pull requests, ${found.size} yours or asking you`);
  const pulls: Pull[] = [];
  for (const { pull, projectId } of found.values()) {
    const checks = await pullChecks(base, projectId, pull.id, req.auth, get);
    const repoUrl = `${base}/${encodeURIComponent(projectId)}/_apis/git/repositories/${encodeURIComponent(pull.repositoryId)}`;
    pulls.push({ ...pull, checks, stats: await statsOf(repoUrl, pull, req.auth, get) });
  }
  return pulls;
}

/**
 * Sizes by pull request and push, kept for the process's life: a push's size never changes, and counting it takes a
 * request per hundred files, so each push is counted once. Failures aren't kept, so the next sync tries again.
 */
const sizes = new Map<string, PullStats>();

async function statsOf(repoUrl: string, pull: Omit<Pull, "checks" | "stats">, auth: string, get: typeof fetch) {
  const key = `${pull.organization}/${pull.repositoryId}/${pull.id}@${pull.head}`;
  const kept = pull.head ? sizes.get(key) : undefined;
  if (kept) return kept;
  const stats = await pullStats(repoUrl, pull.id, auth, get);
  if (pull.head && !("error" in stats)) sizes.set(key, stats);
  return stats;
}

/** One sync: every organization in turn, newest first; one that fails is named and the rest still count. */
export async function syncPulls(req: SyncRequest, get: typeof fetch): Promise<SyncReply> {
  const pulls: Pull[] = [];
  const failures: SyncFailure[] = [];
  const trace: string[] = [];
  for (const organization of req.organizations) {
    try {
      pulls.push(...(await organizationPulls(organization, req, get, trace, failures)));
    } catch (err) {
      failures.push({ organization, error: err instanceof Error ? err.message : String(err), partial: false });
    }
  }
  pulls.sort((a, b) => b.created.localeCompare(a.created));
  return { type: "synced", pulls, failures, trace };
}

/** A request from main, checked where it enters the process. */
export function requestOf(data: unknown): SyncRequest {
  if (isObject(data) && data.type === "sync" && typeof data.auth === "string") {
    const orgs = data.organizations;
    if (Array.isArray(orgs) && orgs.every((o) => typeof o === "string")) {
      return { type: "sync", auth: data.auth, organizations: orgs };
    }
  }
  throw new Error("The sync process got a message that isn't a sync request");
}
