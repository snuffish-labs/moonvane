// The skills in subfolders of where a session starts. Claude Code loads them once Claude works with a file there, long
// after the trust card was answered.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isFolder } from "./skill-settings.js";

/**
 * What git says in `cwd`, item by item. Throws why when it can't. The repository isn't trusted yet, so a program that
 * its settings name as the file monitor doesn't run.
 */
function gitList(cwd: string, ...args: string[]): string[] {
  const { status, stdout, stderr, error } = spawnSync("git", ["-c", "core.fsmonitor=false", ...args], {
    cwd,
    encoding: "utf8",
    timeout: 10_000,
    maxBuffer: Number.POSITIVE_INFINITY,
  });
  if (status !== 0) throw new Error(error?.message ?? stderr.trim());
  return stdout.split("\0").filter(Boolean);
}

/** A file in a `.claude/skills`, or a link in the place of that folder or of its `.claude`. A Mac takes any case. */
const IN_SKILLS = /^(.+)\/\.claude(\/skills(\/.*)?)?$/is;
/** What `git ls-files -s` says of another repository in this one: a submodule. */
const SUBMODULE = /^160000 [^\t]*\t/;

/**
 * Every `.claude/skills` below `cwd`, a folder in a git repository, by its path from there. Found by running Claude Code
 * 2.1.358: it takes them from any depth, through links and from repositories in this one, and leaves out what git
 * ignores, unless it is committed. Agents and commands in subfolders don't load.
 */
export function skillFoldersBelow(cwd: string): string[] {
  const tracked = gitList(cwd, "ls-files", "-z", "--stage");
  const untracked = gitList(cwd, "ls-files", "-z", "--others", "--exclude-standard");
  const files = [...tracked.map((line) => line.slice(line.indexOf("\t") + 1)), ...untracked];
  const own = files.flatMap((file) => {
    const above = IN_SKILLS.exec(file)?.[1];
    return above === undefined ? [] : [`${above}/.claude/skills`];
  });
  // One without `.git` is a submodule that was never fetched, where git would answer for this repository.
  const repositories = [
    ...tracked.filter((line) => SUBMODULE.test(line)).map((line) => line.replace(SUBMODULE, "")),
    // Git names another repository's folder, and not what is in it.
    ...untracked.filter((file) => file.endsWith("/")).map((file) => file.slice(0, -1)),
  ].filter((dir) => existsSync(join(cwd, dir, ".git")));
  const theirs = repositories.flatMap((dir) =>
    [".claude/skills", ...skillFoldersBelow(join(cwd, dir))].map((skills) => `${dir}/${skills}`),
  );
  return [...new Set([...own, ...theirs])].filter((dir) => isFolder(join(cwd, dir))).sort();
}
