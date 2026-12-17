// How big a pull request is, as the inbox's rows show it (board V-PRs: "+312 −48 · 9 files"): the latest iteration's
// changed files, and their lines added and removed from Azure DevOps's own line diff.

import type { PullStats } from "./protocol.js";

type Json = Record<string, unknown>;

const TIMEOUT_MS = 60_000;
const API = "api-version=7.1";
/** Files per line-diff request, so one large pull request doesn't make one huge request. */
const BATCH = 100;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

async function send(url: string, auth: string, get: typeof fetch, body?: unknown): Promise<unknown> {
  const res = await get(url, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  // A refused sign-in comes back as a sign-in page with 203, not a 401.
  if (res.status === 401 || res.status === 203) throw new Error("Azure DevOps refused the sign-in");
  if (!res.ok) {
    // Azure DevOps says why it refused in the body's message, such as which file the line diff couldn't find.
    const why = await res.json().then(
      (b: unknown) => (isObject(b) && typeof b.message === "string" ? `: ${b.message}` : ""),
      () => "",
    );
    throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}${why}`);
  }
  return res.json();
}

async function object(url: string, auth: string, get: typeof fetch): Promise<Json> {
  const data = await send(url, auth, get);
  if (!isObject(data)) throw new Error(`Azure DevOps sent no object for ${new URL(url).pathname}`);
  return data;
}

const commit = (ref: unknown): string | null =>
  isObject(ref) && typeof ref.commitId === "string" ? ref.commitId : null;

/** A changed file as the line diff asks for it: where it is and where it was. */
type Changed = { path: string; originalPath: string };

/** A changed file from an iteration's change entry; null for a folder or anything else that isn't a file. */
function changedOf(entry: Json): Changed | null {
  const item = isObject(entry.item) ? entry.item : {};
  // A pull request's change entries carry no gitObjectType on a file. A folder says isFolder, or "tree"; a submodule
  // says "commit".
  if ((item.gitObjectType ?? "blob") !== "blob" || item.isFolder === true || typeof item.path !== "string") return null;
  return { path: item.path, originalPath: typeof entry.originalPath === "string" ? entry.originalPath : item.path };
}

/** The latest iteration: its id, and the merge base and the source commit it compares. */
async function lastIteration(repoUrl: string, id: number, auth: string, get: typeof fetch) {
  const iterations = await object(`${repoUrl}/pullRequests/${id}/iterations?${API}`, auth, get);
  const last = Array.isArray(iterations.value) ? iterations.value.filter(isObject).at(-1) : undefined;
  const base = commit(last?.commonRefCommit);
  const target = commit(last?.sourceRefCommit);
  if (typeof last?.id !== "number" || !base || !target)
    throw new Error(`Pull request ${id} has no iteration to count yet`);
  return { iteration: last.id, base, target };
}

/** The latest iteration's changed files and the two commits it compares, every page of the changes. */
async function changed(repoUrl: string, id: number, auth: string, get: typeof fetch) {
  const { iteration, base, target } = await lastIteration(repoUrl, id, auth, get);
  const files: Changed[] = [];
  // Azure DevOps may send fewer than asked for and say where to go on (`nextSkip`); no `nextSkip` is the last page.
  for (let skip = 0; ; ) {
    const url = `${repoUrl}/pullRequests/${id}/iterations/${iteration}/changes?$compareTo=0&$top=2000&$skip=${skip}&${API}`;
    const page = await object(url, auth, get);
    const entries = Array.isArray(page.changeEntries) ? page.changeEntries.filter(isObject) : [];
    files.push(...entries.flatMap((e) => changedOf(e) ?? []));
    if (typeof page.nextSkip !== "number" || page.nextSkip <= skip) return { base, target, files };
    skip = page.nextSkip;
  }
}

/**
 * Lines added and removed in Azure DevOps's line diff of some files: an added block counts its new lines, a deleted
 * one its old lines, an edited one both.
 */
export function linesOf(fileDiffs: unknown[]): { added: number; removed: number } {
  const blocks = fileDiffs
    .filter(isObject)
    .flatMap((f) => (Array.isArray(f.lineDiffBlocks) ? f.lineDiffBlocks.filter(isObject) : []));
  const count = (v: unknown) => (typeof v === "number" ? v : 0);
  const added = blocks.filter((b) => b.changeType === "add" || b.changeType === "edit");
  const removed = blocks.filter((b) => b.changeType === "delete" || b.changeType === "edit");
  return {
    added: added.reduce((n, b) => n + count(b.modifiedLinesCount), 0),
    removed: removed.reduce((n, b) => n + count(b.originalLinesCount), 0),
  };
}

/** One pull request's size; a failure is kept on that pull request, so the others still come. */
export async function pullStats(repoUrl: string, id: number, auth: string, get: typeof fetch): Promise<PullStats> {
  try {
    const { base, target, files } = await changed(repoUrl, id, auth, get);
    let added = 0;
    let removed = 0;
    for (let i = 0; i < files.length; i += BATCH) {
      const body = { baseVersionCommit: base, targetVersionCommit: target, fileDiffParams: files.slice(i, i + BATCH) };
      // The line diff (FileDiffs) is still a preview resource in 7.1.
      const data = await send(`${repoUrl}/FileDiffs?api-version=7.1-preview.1`, auth, get, body);
      const list = Array.isArray(data) ? data : isObject(data) && Array.isArray(data.value) ? data.value : null;
      if (!list) throw new Error("Azure DevOps sent no line diff");
      const lines = linesOf(list);
      added += lines.added;
      removed += lines.removed;
    }
    return { files: files.length, added, removed };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
