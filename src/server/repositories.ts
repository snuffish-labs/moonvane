// The repositories on the server, and a worktree for each session that starts in one. It runs as the service's user, who
// owns them.

import { execFile } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { Worktrees } from "../main/coordinator/worktrees.js";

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
