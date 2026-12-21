// The `git.status` feed: the branch and the changed files of a session's folder, as surfaces show them.

import { git } from "../diff.js";

/** Files past this many are counted but not listed, so a surface's data stays small. */
const MAX_FILES = 200;

type FileState = "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflicted";

export type GitStatus = {
  /** Null on a detached HEAD. */
  branch: string | null;
  changed: number;
  files: { path: string; state: FileState }[];
};

function trackedState(xy: string): FileState {
  if (xy.includes("D")) return "deleted";
  if (/[AC]/.test(xy)) return "added";
  return xy.includes("R") ? "renamed" : "modified";
}

/** One entry of `git status --porcelain=v2`; its path follows a fixed number of fields and may hold spaces. */
function fileOf(entry: string): GitStatus["files"][number] | null {
  const fields = entry.split(" ");
  const xy = fields[1] ?? "";
  if (fields[0] === "1") return { path: fields.slice(8).join(" "), state: trackedState(xy) };
  if (fields[0] === "2") return { path: fields.slice(9).join(" "), state: trackedState(xy) };
  if (fields[0] === "u") return { path: fields.slice(10).join(" "), state: "conflicted" };
  if (fields[0] === "?") return { path: fields.slice(1).join(" "), state: "untracked" };
  return null;
}

/** Paths are from the repository's root. Takes no lock, so it never gets in the way of a git command Claude runs. */
export async function gitStatus(cwd: string): Promise<GitStatus> {
  const out = await git(cwd, ["status", "--porcelain=v2", "--branch", "-z"], { GIT_OPTIONAL_LOCKS: "0" });
  const entries = out.split("\0");
  const files: GitStatus["files"] = [];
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
  return { branch, changed: files.length, files: files.slice(0, MAX_FILES) };
}
