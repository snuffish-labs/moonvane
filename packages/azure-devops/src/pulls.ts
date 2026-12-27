// The open pull requests where you, or a team you're in, review or where you are the author, across organizations
// (plan M3, R2). Azure DevOps lists pull requests per project, so this lists each organization's projects first, and
// filters each project's open ones here: its own reviewer filter matches only you by name, never a team of yours.

import { isObject } from "@moonvane/core/json-file";
import { pullAbout } from "./about.js";
import { avatarOf } from "./avatar.js";
import { withComments } from "./comment-counts.js";
import { getJson, type Json } from "./get.js";
import type {
  Checks,
  Policy,
  Pull,
  PullStats,
  Reviewer,
  SyncFailure,
  SyncReply,
  SyncRequest,
  SyncStep,
  Vote,
} from "./protocol.js";
import { pullStats } from "./stats.js";

const API = "api-version=7.1";
const VOTES: readonly Vote[] = [10, 5, 0, -5, -10];

export const text = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new Error(`Azure DevOps sent ${what} without text`);
  return v;
};

/** A GET whose answer is a list. */
export async function listed(url: string, auth: string, get: typeof fetch): Promise<Json[]> {
  const data = await getJson(url, auth, get);
  if (!Array.isArray(data.value)) throw new Error(`Azure DevOps sent no list for ${url}`);
  return data.value.filter(isObject);
}

function reviewerOf(organization: string, r: Json): Reviewer {
  const vote = VOTES.find((v) => v === r.vote) ?? 0;
  return {
    id: text(r.id, "a reviewer"),
    name: text(r.displayName, "a reviewer"),
    ...avatarOf(organization, r),
    vote,
    required: r.isRequired === true,
    ...(r.hasDeclined === true ? { declined: true } : {}),
  };
}

/** Text that is safe as one folder name: the clones folder joins the organization and repository id into a path. */
export function segment(v: unknown, what: string): string {
  const s = text(v, what);
  if (!/^\w[\w.-]*$/.test(s))
    throw new Error(`Azure DevOps sent ${what} that isn't a safe folder name: ${JSON.stringify(s)}`);
  return s;
}

/** A commit id, or null when there is none yet; it goes to git as an argument, so nothing else may pass. */
export function commitOf(v: unknown): string | null {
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

export function branch(ref: unknown): string {
  const name = text(ref, "a branch").replace(/^refs\/heads\//, "");
  if (!isBranchName(name)) throw new Error(`Azure DevOps sent a branch name git doesn't take: ${JSON.stringify(name)}`);
  return name;
}

/** Azure DevOps' own id for the build policy type. */
const BUILD_POLICY = "0609b952-1397-4640-95ec-e00a01b2c241";
/** Its ids for the policies on votes: minimum number of reviewers, and required reviewers. */
const VOTE_POLICIES: unknown[] = ["fa4e907d-c16b-4a4c-9dfa-4906e5d171dd", "fd2167ab-b0be-447a-8ec8-39368250530e"];

function policyAbout(config: Json): Policy["about"] {
  const type = isObject(config.type) ? config.type.id : undefined;
  return type === BUILD_POLICY ? "build" : VOTE_POLICIES.includes(type) ? "votes" : "other";
}

/** The pipeline a build policy runs. */
const pipelineOf = ({ settings }: Json) =>
  isObject(settings) && typeof settings.buildDefinitionId === "number" ? { pipeline: settings.buildDefinitionId } : {};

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
      id: typeof e.config.id === "number" ? String(e.config.id) : policyName(e.config),
      name: policyName(e.config),
      about: policyAbout(e.config),
      state: policyState(e.status),
      blocking: e.config.isBlocking === true,
      ...pipelineOf(e.config),
    })),
  };
}

/** One pull request's checks; a failure is kept on that pull request, so the others still come. */
async function pullChecks(base: string, projectId: string, id: number, auth: string, get: typeof fetch) {
  const artifact = encodeURIComponent(`vstfs:///CodeReview/CodeReviewId/${projectId}/${id}`);
  const url = `${base}/${encodeURIComponent(projectId)}/_apis/policy/evaluations?artifactId=${artifact}&api-version=7.1-preview.1`;
  try {
    return checksOf(await listed(url, auth, get));
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** One pull request from Azure DevOps' answer, checked here where it enters; its checks come separately. */
export function pullOf(
  organization: string,
  p: Json,
): Omit<Pull, "checks" | "stats" | "comments" | "about" | "me" | "askedAs"> {
  const repo = isObject(p.repository) ? p.repository : {};
  const project = isObject(repo.project) ? repo.project : {};
  const author = isObject(p.createdBy) ? p.createdBy : {};
  const head = isObject(p.lastMergeSourceCommit) ? p.lastMergeSourceCommit : {};
  if (typeof p.pullRequestId !== "number") throw new Error("Azure DevOps sent a pull request without an id");
  segment(organization, "an organization");
  const projectName = text(project.name, "a project");
  const repoName = text(repo.name, "a repository");
  const at = (s: string) => encodeURIComponent(s);
  const labels = Array.isArray(p.labels) ? p.labels.filter(isObject) : [];
  return {
    organization,
    project: projectName,
    projectId: text(project.id, "a project"),
    repository: repoName,
    repositoryId: segment(repo.id, "a repository id"),
    id: p.pullRequestId,
    title: text(p.title, "a title"),
    author: {
      id: text(author.id, "an author"),
      name: text(author.displayName, "an author"),
      ...avatarOf(organization, author),
    },
    created: text(p.creationDate, "a date"),
    draft: p.isDraft === true,
    source: branch(p.sourceRefName),
    target: branch(p.targetRefName),
    // A pull request Azure DevOps hasn't merge-checked yet has no commit here.
    head: commitOf(head.commitId),
    // Its other answers (not checked yet, stopped by a policy, failed) say nothing about conflicts.
    conflicts: p.mergeStatus === "conflicts" ? true : p.mergeStatus === "succeeded" ? false : null,
    reviewers: Array.isArray(p.reviewers) ? p.reviewers.filter(isObject).map((r) => reviewerOf(organization, r)) : [],
    tags: labels.flatMap((l) => (typeof l.name === "string" && l.active !== false ? [l.name] : [])),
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
    const [self] = await listed(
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
      for (const g of await listed(`${vssps}?descriptors=${descriptors}&${API}`, auth, get)) {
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
    const page = await listed(`${at}?searchCriteria.status=active&$top=${PAGE}&$skip=${skip}&${API}`, auth, get);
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
  sizes: Map<string, PullStats>,
  active: Set<string>,
  progress: { found(count: number): void; read(): void },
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
  const projects = await listed(`${base}/_apis/projects?stateFilter=wellFormed&$top=1000&${API}`, req.auth, get);
  const found = new Map<string, Omit<Pull, "checks" | "stats" | "comments" | "about">>();
  let read = 0;
  for (const project of projects) {
    const projectId = text(project.id, "a project");
    const open = await activePulls(`${base}/${encodeURIComponent(projectId)}/_apis/git/pullrequests`, req.auth, get);
    read += open.length;
    for (const p of open) {
      const askedAs = askOf(p, me.id, groups);
      if (askedAs === undefined) continue;
      const pull = { ...pullOf(org, p), me: me.id, askedAs };
      found.set(`${pull.repository}/${pull.id}`, pull);
    }
  }
  trace.push(`${org}: ${projects.length} projects, ${read} open pull requests, ${found.size} yours or asking you`);
  progress.found(found.size);
  const pulls: Pull[] = [];
  for (const pull of await withComments([...found.values()], req.auth, get)) {
    const checks = await pullChecks(base, pull.projectId, pull.id, req.auth, get);
    if (pull.head) active.add(sizeKey(pull));
    const about = await pullAbout(pull, req.auth, get);
    pulls.push({ ...pull, checks, about, stats: await statsOf(pull, req.auth, get, sizes) });
    progress.read();
  }
  return pulls;
}

const sizeKey = (pull: Pick<Pull, "organization" | "repositoryId" | "id" | "head">) =>
  `${pull.organization}/${pull.repositoryId}/${pull.id}@${pull.head}`;

/**
 * Counts a pull request's size once per push; failures aren't kept so the next sync tries again.
 * Callers own `sizes` and `syncPulls` drops entries for closed pull requests or older pushes after each sync.
 */
async function statsOf(
  pull: Omit<Pull, "checks" | "stats" | "comments" | "about">,
  auth: string,
  get: typeof fetch,
  sizes: Map<string, PullStats>,
) {
  const key = sizeKey(pull);
  const kept = pull.head ? sizes.get(key) : undefined;
  if (kept) return kept;
  const stats = await pullStats(pull, auth, get);
  if (pull.head && !("error" in stats)) sizes.set(key, stats);
  return stats;
}

/**
 * One sync: every organization in turn, newest first; one that fails is named and the rest still count. `onProgress`
 * hears how far it is.
 */
export async function syncPulls(
  req: SyncRequest,
  get: typeof fetch,
  sizes: Map<string, PullStats> = new Map(),
  onProgress: (step: SyncStep) => void = () => undefined,
): Promise<Omit<Extract<SyncReply, { type: "synced" }>, "wait">> {
  const pulls: Pull[] = [];
  const failures: SyncFailure[] = [];
  const trace: string[] = [];
  const active = new Set<string>();
  const failedOrgs = new Set<string>();
  const step: SyncStep = { found: 0, all: false, read: 0 };
  for (const organization of req.organizations) {
    const progress = {
      found: (count: number) => {
        step.found += count;
        step.all = organization === req.organizations.at(-1);
        onProgress({ ...step });
      },
      read: () => {
        step.read += 1;
        onProgress({ ...step });
      },
    };
    try {
      pulls.push(...(await organizationPulls(organization, req, get, trace, failures, sizes, active, progress)));
    } catch (err) {
      failedOrgs.add(organization);
      failures.push({ organization, error: err instanceof Error ? err.message : String(err), partial: false });
    }
  }
  // Drop sizes for closed PRs, older pushes, and removed organizations; keep cached sizes for orgs that failed this sync.
  for (const key of sizes.keys()) {
    const org = key.slice(0, key.indexOf("/"));
    if (!active.has(key) && !failedOrgs.has(org)) sizes.delete(key);
  }
  pulls.sort((a, b) => b.created.localeCompare(a.created));
  const answered = failedOrgs.size === 0 || req.organizations.some((o) => !failedOrgs.has(o));
  return { type: "synced", pulls, answered, failures, trace };
}

/** A request from main, checked where it enters the process. */
export function requestOf(data: unknown): SyncRequest {
  if (
    isObject(data) &&
    (data.type === "sync" || data.type === "work" || data.type === "discussions" || data.type === "builds") &&
    typeof data.auth === "string"
  ) {
    const orgs = data.organizations;
    if (Array.isArray(orgs) && orgs.every((o) => typeof o === "string")) {
      return { type: data.type, auth: data.auth, organizations: orgs };
    }
  }
  throw new Error("The sync process got a message that isn't a sync request");
}
