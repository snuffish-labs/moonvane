// The skills in subfolders of where a session starts. Claude Code loads them once Claude works with a file there, long
// after the trust card was answered.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";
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

/** How many folders a search without git goes through: about a fifth of a second, and the session waits for it. */
const MOST_FOLDERS = 10_000;
/** What is in a package ran when it was installed, and git's own folder isn't worked in. */
const PASSED_OVER = new Set(["node_modules", ".git"]);

/** Whether `path` is `dir` or in it. */
const isIn = (dir: string, path: string): boolean =>
  path === dir || path.startsWith(dir.endsWith(sep) ? dir : dir + sep);

/** The folder a path leads to; null for a file, and for one that leads nowhere, which Claude Code can't follow either. */
function realFolder(path: string): string | null {
  try {
    return isFolder(path) ? realpathSync(path) : null;
  } catch {
    return null;
  }
}

/** A folder to go through, by its path from where the session starts, and where it leads when it is a link. */
type Below = { dir: string; real: string | null };

/** The folders right in `cwd`'s folder `dir`, and why they can't be told. */
function foldersIn(cwd: string, dir: string): { folders: Below[]; failed: string | null } {
  const folder = join(cwd, dir);
  try {
    const entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    const folders = entries.flatMap((entry): Below[] => {
      const real = entry.isSymbolicLink() ? realFolder(join(folder, entry.name)) : null;
      const goes = !PASSED_OVER.has(entry.name) && (entry.isDirectory() || real !== null);
      return goes ? [{ dir: dir === "" ? entry.name : `${dir}/${entry.name}`, real }] : [];
    });
    return { folders, failed: null };
  } catch (err) {
    // One that went away meanwhile holds nothing.
    const gone = !existsSync(folder);
    return { folders: [], failed: gone ? null : err instanceof Error ? err.message : String(err) };
  }
}

/**
 * The same for a `cwd` that isn't in a git repository, nearest first, and why some couldn't be looked for. Found by
 * running Claude Code 2.1.358: there it takes them from every folder below, through links too, also from one that a
 * repository inside ignores. So git's lists don't do, and this goes through the folders.
 */
export function skillFoldersWithoutGit(cwd: string): { dirs: string[]; failed: string | null } {
  const home = existsSync(homedir()) ? realpathSync(homedir()) : null;
  // A Mac asks the user before a program may look in Documents or Downloads.
  if (home !== null && isIn(cwd, home)) return { dirs: [], failed: "the whole home folder isn't searched" };
  const linked = new Set<string>();
  // A folder in here is found where it is, and a link back up would never end.
  const known = (real: string) => linked.has(real) || isIn(cwd, real) || isIn(real, cwd);
  const below: Below[] = [{ dir: "", real: null }];
  let failed: string | null = null;
  for (const [i, { dir }] of below.entries()) {
    if (i === MOST_FOLDERS) {
      failed = `only the nearest ${MOST_FOLDERS} folders were searched`;
      break;
    }
    const found = foldersIn(cwd, dir);
    failed ??= found.failed;
    for (const folder of found.folders) {
      if (folder.real !== null && known(folder.real)) continue;
      if (folder.real !== null) linked.add(folder.real);
      below.push(folder);
    }
  }
  const dirs = below.slice(1, MOST_FOLDERS).map(({ dir }) => `${dir}/.claude/skills`);
  return { dirs: dirs.filter((dir) => realFolder(join(cwd, dir)) !== null), failed };
}
