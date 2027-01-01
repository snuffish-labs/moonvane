// The repositories on the server, and a worktree for each session that starts in one. It runs as the service's user, who
// owns them.

import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ServerRepository } from "@moonvane/core/host-line";
import { Worktrees } from "../main/coordinator/worktrees.js";
import { whereIs } from "../main/sessions/repository.js";
import { workLeftIn } from "../main/sessions/work-left.js";
import { count, notPushed, onlyHereWords } from "./words.js";

/** A fetch over a slow line can take a while, and one that hangs must not hold up the command for good. */
const FETCH_MS = 120_000;

/** The repositories in `folder`, as `owner/name`, each with where it is pushed. */
export const placedIn = (folder: string): ServerRepository[] =>
  repositoriesIn(folder).map((name) => ({ name, place: whereIs(join(folder, name)).repository.id }));

const saidUnread = new Set<string>();

/** The host looks at each change of a session, and says it once. */
function sayUnread(dir: string, why: string): void {
  if (saidUnread.has(dir)) return;
  saidUnread.add(dir);
  process.stderr.write(`moonvane: can't look for repositories in ${dir}: ${why}\n`);
}

/**
 * The repositories in `folder`, as `owner/name`. A folder that only root reads, such as a disk's `lost+found`, goes to
 * `onUnread` and doesn't hide the others.
 */
export function repositoriesIn(folder: string, onUnread = sayUnread): string[] {
  const inside = (dir: string) => {
    if (!existsSync(dir)) return [];
    try {
      return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map(({ name }) => name);
    } catch (err) {
      onUnread(dir, (err as Error).message);
      return [];
    }
  };
  const all = inside(folder).flatMap((owner) => inside(join(folder, owner)).map((name) => `${owner}/${name}`));
  return all.filter((name) => existsSync(join(folder, name, ".git"))).sort();
}

/** The one that `said` names: whole, or by its name alone when only one owner has it. */
export function repositoryNamed(said: string, folder: string): string {
  const all = repositoriesIn(folder);
  // GitHub and Azure DevOps ignore case too.
  const isSaid = (name = "") => name.toLowerCase() === said.toLowerCase();
  const named = all.filter((one) => isSaid(one) || isSaid(one.split("/")[1]));
  const [only, other] = all.includes(said) ? [said] : named;
  if (only && !other) return only;
  if (other) throw new Error(`${named.length} repositories are called ${said}: ${named.join(", ")}.`);
  const there = all.length > 0 ? `The server has ${all.join(", ")}.` : `There is none in ${folder}.`;
  throw new Error(`The server has no repository ${said}. ${there}`);
}

/** Has the clone in `repo` hold what its remote has now. One without a remote is as new as it gets. */
async function bringUpToDate(repo: string): Promise<void> {
  const git = async (...args: string[]) => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
    const { stdout } = await promisify(execFile)("git", ["-C", repo, ...args], { env, timeout: FETCH_MS });
    return stdout.trim();
  };
  if ((await git("remote")) === "") return;
  await git("pull", "--ff-only", "--quiet");
}

const gitIn = async (repo: string, ...args: string[]) =>
  (await promisify(execFile)("git", ["-C", repo, ...args])).stdout.trim();

/** The folders with a checkout of the repository at `repo`: its own, and its worktrees. */
export async function treesIn(repo: string): Promise<string[]> {
  const said = (await gitIn(repo, "worktree", "list", "--porcelain")).matchAll(/^worktree (.+)$/gm);
  // git still names a folder that was deleted by hand. Its branch is there, with all that was committed.
  return [...said].map(([, tree = ""]) => tree).filter(existsSync);
}

async function read(repo: string): Promise<string[]> {
  const lines: string[] = [];
  const trees = await treesIn(repo);
  for (const tree of trees) {
    const words = onlyHereWords({ onlyHere: await workLeftIn(tree).catch(() => null) });
    if (words) lines.push(`${tree}: ${words}`);
  }
  const branches = await gitIn(repo, "for-each-ref", "--format=%(refname:short) %(worktreepath)", "refs/heads");
  for (const [, branch = "", tree = ""] of branches.matchAll(/^(\S+) ?(.*)$/gm)) {
    if (trees.includes(tree)) continue;
    const commits = Number(await gitIn(repo, "rev-list", "--count", `refs/heads/${branch}`, "--not", "--remotes"));
    if (commits > 0) lines.push(`${repo}, branch ${branch}: ${notPushed(commits)}`);
  }
  const stashes = (await gitIn(repo, "stash", "list")).split("\n").filter(Boolean).length;
  if (stashes > 0) lines.push(`${repo}: ${count(stashes, "stash", "stashes")}`);
  return lines;
}

/**
 * What only this server has in the repository at `repo`: a line for each of its folders, each branch in none, and its
 * stashes. One that can't be read says so.
 */
export const leftInOne = (repo: string): Promise<string[]> =>
  read(repo).catch(() => [`${repo}: ${onlyHereWords({ onlyHere: null })}`]);

/** The same for every repository in `folder`. What can't be read says so, and doesn't hide the others. */
export async function leftIn(folder: string): Promise<string[]> {
  const unread: string[] = [];
  const repos = repositoriesIn(folder, (dir, why) => unread.push(`${dir}: can't be read (${why})`)).map((name) =>
    join(folder, name),
  );
  const left = await Promise.all(repos.map(leftInOne));
  return [...unread, ...left.flat()];
}

export type Places = { folder: string; worktrees: Worktrees };

/** Where the repositories are in the service's `home`, and where its sessions' worktrees go in its `state` folder. */
export function placesIn(home: string, state: string): Places {
  // Two folders down: `Worktrees` takes no clone from the folder over its own, and `home` is often `state`.
  return { folder: join(home, "repos"), worktrees: new Worktrees(join(state, "sessions", "worktrees")) };
}

/** Makes the worktree that a session with `task` in `repository` starts in, from the newest commit. */
export async function placeFor(
  repository: string,
  task: string,
  { folder, worktrees }: Places,
): Promise<{ cwd: string; repository: string }> {
  const repo = join(folder, repositoryNamed(repository, folder));
  await bringUpToDate(repo);
  return { cwd: await worktrees.makeFor(repo, task, () => []), repository: repo };
}
