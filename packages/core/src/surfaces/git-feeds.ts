// The git feeds: the branch, the changed files and the diff totals of a session's folder, as surfaces show them.

import { join } from "node:path";
import { git } from "../review/git.js";
import { withKeptIndex } from "../review/kept-index.js";
import { sharedRead } from "../review/shared-read.js";

/** Files past this many are counted but not listed, so a surface's data stays small. */
const MAX_FILES = 200;

type FileState = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";

export type GitStatus = {
  /** Null on a detached HEAD. */
  branch: string | null;
  changed: number;
  /** `id` is the path: a comment on a file in an `each` follows it by `id` when its state changes. */
  files: { id: string; path: string; state: FileState }[];
};

type ChangedFile = { path: string; state: FileState };

function trackedState(xy: string): FileState {
  if (xy.includes("D")) return "deleted";
  if (/[AC]/.test(xy)) return "added";
  return xy.includes("R") ? "renamed" : "modified";
}

/** One entry of `git status --porcelain=v2`; its path follows a fixed number of fields and may hold spaces. */
function fileOf(entry: string): ChangedFile | null {
  const fields = entry.split(" ");
  const xy = fields[1] ?? "";
  if (fields[0] === "1") return { path: fields.slice(8).join(" "), state: trackedState(xy) };
  if (fields[0] === "2") return { path: fields.slice(9).join(" "), state: trackedState(xy) };
  if (fields[0] === "u") return { path: fields.slice(10).join(" "), state: "conflicted" };
  if (fields[0] === "?") return { path: fields.slice(1).join(" "), state: "untracked" };
  return null;
}

/**
 * Paths are from `cwd`, as `open-file` takes them, and absolute for a file outside it. Takes no lock, so it never gets
 * in the way of a git command Claude runs.
 */
export const gitStatus = sharedRead(async (cwd: string): Promise<GitStatus> => {
  const args = ["status", "--porcelain=v2", "--branch", "--untracked-files=all", "-z"];
  const out = await withKeptIndex(cwd, (env) => git(cwd, args, env));
  const entries = out.split("\0");
  const files: ChangedFile[] = [];
  let branch: string | null = null;
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i] ?? "";
    if (entry.startsWith("# branch.head ")) {
      const head = entry.slice("# branch.head ".length);
      branch = head === "(detached)" ? null : head;
    }
    const file = fileOf(entry);
    if (file) files.push(file);
    // With -z a rename's old path is an entry of its own, which could read as a file.
    if (entry.startsWith("2 ")) i += 1;
  }
  if (files.length === 0) return { branch, changed: 0, files: [] };
  // Only the paths need it, and a session's folder is read every few seconds.
  const prefix = (await git(cwd, ["rev-parse", "--show-prefix"])).replace(/\n$/, "");
  const up = "../".repeat(prefix.split("/").length - 1);
  const fromCwd = (path: string) => (path.startsWith(prefix) ? path.slice(prefix.length) : join(cwd, up, path));
  const listed = ({ path, state }: ChangedFile) => ({ id: fromCwd(path), path: fromCwd(path), state });
  return { branch, changed: files.length, files: files.slice(0, MAX_FILES).map(listed) };
});

export type GitDiffStat = { files: number; added: number; removed: number };

/** The last commit, or git's empty tree before the first one. Rejects in a folder without git. */
export async function lastCommit(cwd: string): Promise<string> {
  await git(cwd, ["rev-parse", "--git-dir"]);
  const id = await git(cwd, ["rev-parse", "--verify", "-q", "HEAD"]).catch(() =>
    git(cwd, ["hash-object", "-t", "tree", "--stdin"], undefined, ""),
  );
  return id.trim();
}

/** What changed in tracked files since the last commit, staged or not. A binary file counts, but has no lines. */
export async function gitDiffStat(cwd: string): Promise<GitDiffStat> {
  const args = ["diff", "--numstat", "--no-ext-diff", "--no-relative", await lastCommit(cwd), "--"];
  const out = await git(cwd, args, { GIT_OPTIONAL_LOCKS: "0" });
  const total: GitDiffStat = { files: 0, added: 0, removed: 0 };
  for (const line of out.split("\n").filter(Boolean)) {
    const [added, removed] = line.split("\t");
    total.files += 1;
    total.added += Number(added) || 0;
    total.removed += Number(removed) || 0;
  }
  return total;
}
