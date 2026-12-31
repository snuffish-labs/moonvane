// The repositories on the server, and a worktree for each session that starts in one. It runs as the service's user, who
// owns them.

import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { Worktrees } from "../main/coordinator/worktrees.js";
import { workLeftIn } from "../main/sessions/work-left.js";
import { count, onlyHereWords } from "./words.js";

/** A fetch over a slow line can take a while, and one that hangs must not hold up the command for good. */
const FETCH_MS = 120_000;

/** The repositories in `folder`, as `owner/name`. */
export function repositoriesIn(folder: string): string[] {
  const inside = (dir: string) =>
    existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map(({ name }) => name)
      : [];
  const all = inside(folder).flatMap((owner) => inside(join(folder, owner)).map((name) => `${owner}/${name}`));
  return all.filter((name) => existsSync(join(folder, name, ".git"))).sort();
}

/** The one that `said` names: whole, or by its name alone when only one owner has it. */
function repositoryNamed(said: string, folder: string): string {
  const all = repositoriesIn(folder);
  const named = all.filter((one) => one === said || one.split("/")[1] === said);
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

/** A line for each folder of the repositories in `folder`, and each branch in none, that has work only this server has. */
export async function leftIn(folder: string): Promise<string[]> {
  const lines: string[] = [];
  for (const name of repositoriesIn(folder)) {
    const repo = join(folder, name);
    const trees = (await gitIn(repo, "worktree", "list", "--porcelain")).matchAll(/^worktree (.+)$/gm);
    for (const [, tree = ""] of trees) {
      // One whose folder was deleted by hand holds nothing any more.
      if (!existsSync(tree)) continue;
      const onlyHere = await workLeftIn(tree).catch(() => null);
      const words = onlyHereWords({ onlyHere });
      if (words) lines.push(`${tree}: ${words}`);
    }
    const branches = await gitIn(repo, "for-each-ref", "--format=%(refname:short) %(worktreepath)", "refs/heads");
    // No folder follows the name of a branch that is checked out nowhere.
    for (const [, branch = ""] of branches.matchAll(/^(\S+) ?$/gm)) {
      const commits = Number(await gitIn(repo, "rev-list", "--count", `refs/heads/${branch}`, "--not", "--remotes"));
      if (commits > 0) lines.push(`${repo}, branch ${branch}: ${count(commits, "commit")} not pushed`);
    }
  }
  return lines;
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
