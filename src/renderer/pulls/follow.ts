// Where your drafts stand after a push (issue 1861). Only to show them: the kept draft has the line and commit it was
// written on, and main finds its line again from those when it posts, so a mistake here never sends one to another line.

import { landingOf, type PullIteration } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { linesOf } from "../review/comments.js";
import type { PullDraft } from "./drafts.js";

/** A line of the code as Files shows it. */
type Near = { path: string; line: number };

/**
 * `here`: under its line, as `shown` has it, the draft itself where nothing moved it. `waits`: above the files, with
 * why; `changed` when its line changed or is gone, and `near` is what stands there now, null for none.
 */
export type Stand =
  | { state: "reading" }
  | { state: "here"; shown: PullDraft; was: string | null }
  | { state: "waits"; why: string; changed: boolean; near: Near | null };

/** The pushes, and what each older one with drafts on it lacks of the one Files shows, by its number. */
export type Since = { pushes: readonly PullIteration[]; diffs: ReadonlyMap<number, readonly FileDiff[]>; host: string };

/** A push's number by its commit; the last one, as main takes it, when a force push went back to it. */
const pushAt = (pushes: readonly PullIteration[], head: string | null | undefined) =>
  pushes.findLast((p) => p.head === head)?.id;

/** The older pushes with drafts to follow to `head`, the commit Files shows: what to read the changes since. */
export function pushesToFollow(
  drafts: readonly PullDraft[],
  pushes: readonly PullIteration[],
  head: string | null | undefined,
): { from: number; to: number }[] {
  const to = pushAt(pushes, head);
  const froms = new Set(drafts.filter((d) => isOlder(d, head) && !d.removed).map((d) => pushAt(pushes, d.head)));
  return [...froms].flatMap((from) => (from !== undefined && to !== undefined && from < to ? [{ from, to }] : []));
}

/** Whether a draft on a line was written on another commit than the one Files shows. */
export const isOlder = (d: PullDraft, head: string | null | undefined) => d.thread === undefined && d.head !== head;

/** Why a draft from another push can't be followed to `head`; null when it can. */
function unfollowed(d: PullDraft, head: string | null | undefined, { pushes, host }: Since): string | null {
  if (d.head === null) return "not known which push it was written on";
  const [from, to] = [pushAt(pushes, d.head), pushAt(pushes, head)];
  if (from === undefined) return `${host} doesn't list the push it was written on`;
  if (to === undefined) return `${host} doesn't list the push shown here`;
  if (from > to) return "written on a later push than the one shown";
  // A rebase, or a merge of the target, moves it, which the changes between two pushes don't tell.
  return d.removed ? "on a removed line, which can't be followed past a push" : null;
}

/** Where a draft from another push stands in the code at `head`. */
export function standOf(d: PullDraft, head: string | null | undefined, since: Since): Stand {
  const why = unfollowed(d, head, since);
  if (why !== null) return { state: "waits", why, changed: false, near: null };
  const files = since.diffs.get(pushAt(since.pushes, d.head) ?? 0) ?? [];
  const at = landingOf(files, d);
  if (!at) return changedAt(d, files);
  if (at.path === d.path && at.line === d.line) return { state: "here", shown: d, was: null };
  const was = `${at.path === d.path ? "" : `${d.path}, `}${linesWord(d)} ${linesOf(d)}`;
  return { state: "here", shown: { ...d, ...at }, was };
}

function changedAt(d: PullDraft, files: readonly FileDiff[]): Stand {
  const file = fileOf(files, d.path);
  const isGone = file?.status === "deleted";
  return {
    state: "waits",
    why: `${isGone ? "file deleted" : `${linesWord(d)} changed`} after you wrote it`,
    changed: true,
    near: file && !isGone ? { path: file.path, line: nearLine(files, file, d) } : null,
  };
}

export const linesWord = (d: { end?: number }) => (d.end === undefined ? "line" : "lines");

const fileOf = (files: readonly FileDiff[], path: string) =>
  files.find((f) => f.status !== "added" && (f.oldPath ?? f.path) === path);

/** The line that stands where a changed one was: the one put in its place, else the one after the cut. */
function nearLine(files: readonly FileDiff[], file: FileDiff, { path, line }: Near): number {
  const still = landingOf(files, { path, line });
  if (still) return still.line;
  const hunk = file.hunks.find((h) => line < h.oldStart + h.oldLines);
  const lines = hunk?.lines ?? [];
  const at = lines.findIndex((l) => l.old === line);
  const cut = lines.slice(0, at).findLastIndex((l) => l.kind !== "del") + 1;
  const after = lines.slice(at).filter((l) => l.kind !== "del");
  const end = after.findIndex((l) => l.kind !== "add");
  const put = end === -1 ? after : after.slice(0, end);
  return (put[Math.min(at - cut, put.length - 1)] ?? after[0])?.new ?? Math.max(1, hunk?.newStart ?? 1);
}
