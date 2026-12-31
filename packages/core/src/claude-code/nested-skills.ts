// The skills in subfolders of where a session starts. Claude Code loads them once Claude works with a file there, long
// after the trust card was answered.

import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";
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

const isLink = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

/**
 * Every `.claude/skills` that git knows of below `cwd`, a folder in a git repository, and every link, by their paths from
 * there: git lists a link as one file, and not what is behind it.
 */
function listedByGit(cwd: string): { dirs: string[]; links: string[] } {
  const tracked = gitList(cwd, "ls-files", "-z", "--stage");
  const untracked = gitList(cwd, "ls-files", "-z", "--others", "--exclude-standard");
  const files = [...tracked.map((line) => line.slice(line.indexOf("\t") + 1)), ...untracked];
  const own = files.flatMap((file) => {
    const above = IN_SKILLS.exec(file)?.[1];
    return above === undefined ? [] : [`${above}/.claude/skills`];
  });
  // Looked at on the disk: git goes on calling a committed file a file when a link has taken its place.
  const ownLinks = files.filter((file) => !file.endsWith("/") && isLink(join(cwd, file)));
  // One without `.git` is a submodule that was never fetched, where git would answer for this repository.
  const repositories = [
    ...tracked.filter((line) => SUBMODULE.test(line)).map((line) => line.replace(SUBMODULE, "")),
    // Git names another repository's folder, and not what is in it.
    ...untracked.filter((file) => file.endsWith("/")).map((file) => file.slice(0, -1)),
  ].filter((dir) => !isLink(join(cwd, dir)) && existsSync(join(cwd, dir, ".git")));
  const theirs = repositories.map((dir) => {
    const { dirs, links } = listedByGit(join(cwd, dir));
    const from = (path: string) => `${dir}/${path}`;
    return { dirs: [".claude/skills", ...dirs].map(from), links: links.map(from) };
  });
  return {
    dirs: [...own, ...theirs.flatMap(({ dirs }) => dirs)],
    links: [...ownLinks, ...theirs.flatMap(({ links }) => links)],
  };
}

/**
 * Every `.claude/skills` below `cwd`, a folder in a git repository, by its path from there, and why some couldn't be
 * looked for. Throws when git can't answer. Found by running Claude Code 2.1.358: it takes them from any depth, through
 * links and from repositories in this one, and leaves out what git ignores, unless it is committed. Behind a link to a
 * folder outside `cwd` it takes them all, also what a repository there ignores. Agents and commands in subfolders don't
 * load.
 */
export function skillFoldersBelow(cwd: string): { dirs: string[]; failed: string | null } {
  const { dirs, links } = listedByGit(cwd);
  const behind = goThrough(cwd, [], linkedFolders(cwd, links.sort()));
  const listed = dirs.filter((dir) => realFolder(join(cwd, dir)) !== null);
  return { dirs: [...new Set([...listed, ...behind.dirs])].sort(), failed: behind.failed };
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

/** A folder to go through: its path from where the session starts, and its real one. */
type Below = { dir: string; real: string };

/** The folders behind `links`, but not those in `cwd`: they are found where they are. */
function linkedFolders(cwd: string, links: string[]): Below[] {
  const start = realpathSync(cwd);
  return links.flatMap((dir) => {
    const real = PASSED_OVER.has(basename(dir)) ? null : realFolder(join(cwd, dir));
    return real === null || isIn(start, real) ? [] : [{ dir, real }];
  });
}

/** The folders right in `cwd`'s folder `at`, those behind links out of `cwd` there, and why they can't be told. */
function foldersIn(cwd: string, at: Below): { folders: Below[]; links: Below[]; failed: string | null } {
  const folder = join(cwd, at.dir);
  const pathOf = (name: string) => (at.dir === "" ? name : `${at.dir}/${name}`);
  try {
    const entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    const folders = entries
      .filter((entry) => entry.isDirectory() && !PASSED_OVER.has(entry.name))
      .map(({ name }) => ({ dir: pathOf(name), real: join(at.real, name) }));
    const links = entries.filter((entry) => entry.isSymbolicLink()).map(({ name }) => pathOf(name));
    return { folders, links: linkedFolders(cwd, links), failed: null };
  } catch (err) {
    // One that went away meanwhile holds nothing.
    const gone = !existsSync(folder);
    return { folders: [], links: [], failed: gone ? null : err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Every `.claude/skills` in the folders `from` and below them, and why some couldn't be looked for. Nearest first, and
 * what is behind links last, so that a big folder there doesn't take the place of the session's own.
 */
function goThrough(cwd: string, from: Below[], links: Below[]): { dirs: string[]; failed: string | null } {
  const home = existsSync(homedir()) ? realpathSync(homedir()) : null;
  // Each folder once, or a link back up would never end. Where the session starts is searched already.
  const seen = new Set([realpathSync(cwd)]);
  const below: Below[] = [];
  let failed: string | null = null;
  const add = (folders: Below[]) => {
    for (const folder of folders) {
      if (seen.has(folder.real)) continue;
      seen.add(folder.real);
      // A Mac asks the user before a program may look in Documents or Downloads.
      if (home !== null && isIn(folder.real, home)) failed ??= "the whole home folder isn't searched";
      else below.push(folder);
    }
  };
  add(from);
  let behind = links;
  for (let i = 0; ; i++) {
    if (i === below.length) {
      add(behind);
      behind = [];
    }
    const folder = below[i];
    if (folder === undefined) break;
    if (i === MOST_FOLDERS) {
      failed = `only the nearest ${MOST_FOLDERS} folders were searched`;
      break;
    }
    const found = foldersIn(cwd, folder);
    failed ??= found.failed;
    add(found.folders);
    behind = [...behind, ...found.links];
  }
  const dirs = below.slice(0, MOST_FOLDERS).map(({ dir }) => `${dir}/.claude/skills`);
  return { dirs: dirs.filter((dir) => realFolder(join(cwd, dir)) !== null), failed };
}

/**
 * The same for a `cwd` that isn't in a git repository, nearest first. Found by running Claude Code 2.1.358: there it
 * takes them from every folder below, through links too, also from one that a repository inside ignores. So git's lists
 * don't do, and this goes through the folders.
 */
export function skillFoldersWithoutGit(cwd: string): { dirs: string[]; failed: string | null } {
  const real = realpathSync(cwd);
  const home = existsSync(homedir()) ? realpathSync(homedir()) : null;
  if (home !== null && isIn(real, home)) return { dirs: [], failed: "the whole home folder isn't searched" };
  const { folders, links, failed } = foldersIn(cwd, { dir: "", real });
  const { dirs, failed: failedBelow } = goThrough(cwd, folders, links);
  return { dirs, failed: failed ?? failedBelow };
}
