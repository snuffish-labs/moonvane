// How big a pull request is, as the inbox's rows show it (board V-PRs: "+312 −48 · 9 files"): the latest iteration's
// changed files, and their lines added and removed from Azure DevOps's own line diff.

import { isObject } from "@moonvane/core/json-file";
import { type IterationChange, iterationChanges, latestIteration, type PullRef, postJson, repoUrl } from "./get.js";
import type { PullStats } from "./protocol.js";

/** Files per line-diff request, so one large pull request doesn't make one huge request. */
const BATCH = 100;

const commit = (ref: unknown): string | null =>
  isObject(ref) && typeof ref.commitId === "string" ? ref.commitId : null;

type FileDiffParam = { path?: string; originalPath?: string };

/**
 * Builds one `FileDiffs` entry: Azure DevOps answers 400 Bad Request when `originalPath` is sent for an added file
 * (not in the base commit) or `path` is sent for a deleted file (not in the target commit).
 */
function fileDiffParamOf(change: Pick<IterationChange, "path" | "originalPath" | "changeType">): FileDiffParam {
  const types = new Set(
    change.changeType
      .toLowerCase()
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean),
  );
  if (types.has("add")) return { path: change.path };
  if (types.has("delete")) return { originalPath: change.originalPath };
  return { path: change.path, originalPath: change.originalPath };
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
export async function pullStats(ref: PullRef, auth: string, fetcher: typeof fetch): Promise<PullStats> {
  try {
    const last = await latestIteration(ref, auth, fetcher);
    const base = commit(last.commonRefCommit);
    const target = commit(last.sourceRefCommit);
    if (!base || !target) throw new Error(`Pull request ${ref.id} has no iteration to count yet`);
    const files = (await iterationChanges(ref, last.id, 0, auth, fetcher)).map(fileDiffParamOf);
    let added = 0;
    let removed = 0;
    const diffsUrl = `${repoUrl(ref)}/FileDiffs?api-version=7.1-preview.1`;
    for (let i = 0; i < files.length; i += BATCH) {
      const body = { baseVersionCommit: base, targetVersionCommit: target, fileDiffParams: files.slice(i, i + BATCH) };
      // The line diff (FileDiffs) is still a preview resource in 7.1.
      const data = await postJson(diffsUrl, body, auth, fetcher);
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
