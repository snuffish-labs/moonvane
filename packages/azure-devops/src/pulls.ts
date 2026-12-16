// The open pull requests where you review or are the author, across organizations (plan M3, R2). Azure DevOps lists
// pull requests per project, so this lists each organization's projects first.

import type { Pull, Reviewer, SyncReply, SyncRequest, Vote } from "./protocol.js";

const API = "api-version=7.1";
const TIMEOUT_MS = 60_000;
const VOTES: readonly Vote[] = [10, 5, 0, -5, -10];

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, what: string): string => {
  if (typeof v !== "string") throw new Error(`Azure DevOps sent ${what} without text`);
  return v;
};

async function list(url: string, auth: string, get: typeof fetch): Promise<Json[]> {
  // A stalled request would hold up every later sync, since main waits for each answer.
  const res = await get(url, {
    headers: { Authorization: auth, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // A refused sign-in comes back as a sign-in page with 203, not a 401.
  if (res.status === 401 || res.status === 203) throw new Error("Azure DevOps refused the sign-in");
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
  const data: unknown = await res.json();
  if (!isObject(data) || !Array.isArray(data.value)) throw new Error(`Azure DevOps sent no list for ${url}`);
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

const branch = (ref: unknown) => text(ref, "a branch").replace(/^refs\/heads\//, "");

/** One pull request from Azure DevOps' answer, checked here where it enters. */
export function pullOf(organization: string, p: Json): Pull {
  const repo = isObject(p.repository) ? p.repository : {};
  const project = isObject(repo.project) ? repo.project : {};
  const author = isObject(p.createdBy) ? p.createdBy : {};
  const head = isObject(p.lastMergeSourceCommit) ? p.lastMergeSourceCommit : {};
  if (typeof p.pullRequestId !== "number") throw new Error("Azure DevOps sent a pull request without an id");
  const projectName = text(project.name, "a project");
  const repoName = text(repo.name, "a repository");
  const at = (s: string) => encodeURIComponent(s);
  return {
    organization,
    project: projectName,
    repository: repoName,
    id: p.pullRequestId,
    title: text(p.title, "a title"),
    author: { id: text(author.id, "an author"), name: text(author.displayName, "an author") },
    created: text(p.creationDate, "a date"),
    draft: p.isDraft === true,
    source: branch(p.sourceRefName),
    target: branch(p.targetRefName),
    // A pull request Azure DevOps hasn't merge-checked yet has no commit here.
    head: typeof head.commitId === "string" ? head.commitId : null,
    reviewers: Array.isArray(p.reviewers) ? p.reviewers.filter(isObject).map(reviewerOf) : [],
    url: `https://dev.azure.com/${at(organization)}/${at(projectName)}/_git/${at(repoName)}/pullrequest/${p.pullRequestId}`,
  };
}

/** The open pull requests in one organization that `me` reviews or wrote, each once. */
async function organizationPulls(org: string, req: SyncRequest, get: typeof fetch): Promise<Pull[]> {
  const base = `https://dev.azure.com/${encodeURIComponent(org)}`;
  const projects = await list(`${base}/_apis/projects?stateFilter=wellFormed&$top=1000&${API}`, req.auth, get);
  const found = new Map<string, Pull>();
  for (const project of projects) {
    const at = `${base}/${encodeURIComponent(text(project.id, "a project"))}/_apis/git/pullrequests`;
    for (const who of ["reviewerId", "creatorId"]) {
      const url = `${at}?searchCriteria.status=active&searchCriteria.${who}=${encodeURIComponent(req.me)}&$top=1000&${API}`;
      for (const p of await list(url, req.auth, get)) {
        const pull = pullOf(org, p);
        found.set(`${pull.repository}/${pull.id}`, pull);
      }
    }
  }
  return [...found.values()];
}

/** One sync: every organization in turn, newest first; one that fails is named and the rest still count. */
export async function syncPulls(req: SyncRequest, get: typeof fetch): Promise<SyncReply> {
  const pulls: Pull[] = [];
  const failures: { organization: string; error: string }[] = [];
  for (const organization of req.organizations) {
    try {
      pulls.push(...(await organizationPulls(organization, req, get)));
    } catch (err) {
      failures.push({ organization, error: err instanceof Error ? err.message : String(err) });
    }
  }
  pulls.sort((a, b) => b.created.localeCompare(a.created));
  return { type: "synced", pulls, failures };
}

/** A request from main, checked where it enters the process. */
export function requestOf(data: unknown): SyncRequest {
  if (isObject(data) && data.type === "sync" && typeof data.auth === "string" && typeof data.me === "string") {
    const orgs = data.organizations;
    if (Array.isArray(orgs) && orgs.every((o) => typeof o === "string")) {
      return { type: "sync", auth: data.auth, me: data.me, organizations: orgs };
    }
  }
  throw new Error("The sync process got a message that isn't a sync request");
}
