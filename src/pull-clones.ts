// Klådler's own clones of teammates' repositories (plan M3, F1; decision 0012): one per repository in the profile,
// fetched with the Azure DevOps sign-in, and a worktree per pull request at its source commit for Claude's first
// read; and, for your own pull request, a worktree on its branch for a fix session (plan M6, decision 0023). No
// Electron import, so tests use real git.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Pull } from "@kladler/azure-devops/protocol";

/** What finds a pull request's branch: where its repository lives and which commit to check out. */
export type PullCheckout = Pick<
  Pull,
  "organization" | "project" | "repository" | "repositoryId" | "id" | "source" | "head"
>;

const MAX_OUTPUT = 16 * 1024 * 1024;

function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-C", cwd, ...args],
      // Never asks on a terminal for a password: a refused sign-in fails here and says so.
      { encoding: "utf8", maxBuffer: MAX_OUTPUT, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...env } },
      (err, out, stderr) => {
        if (err) reject(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || err.message}`));
        else resolve(out);
      },
    );
  });
}

/**
 * The sign-in for one git command, in its environment: never on the command line, where other users' `ps` would
 * see it, and never in the clone's config.
 */
const signedIn = (auth: string): NodeJS.ProcessEnv => ({
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "http.extraHeader",
  GIT_CONFIG_VALUE_0: `Authorization: ${auth}`,
});

const repoDir = (root: string, p: PullCheckout) => join(root, p.organization, p.repositoryId);
const worktreeDir = (root: string, p: PullCheckout) => join(root, p.organization, `${p.repositoryId}-pr-${p.id}`);
const fixDir = (root: string, p: PullCheckout) => join(root, p.organization, `${p.repositoryId}-fix-${p.id}`);

/** The repository's address in Azure DevOps. */
export const remoteOf = (p: PullCheckout) =>
  `https://dev.azure.com/${[p.organization, p.project].map(encodeURIComponent).join("/")}/_git/${encodeURIComponent(p.repository)}`;

/**
 * The pull request's source branch checked out in a worktree of its own, at the commit the inbox saw (or the branch's
 * tip when Azure DevOps sent none); returns the worktree's folder. `remote` is the repository to fetch from.
 */
export async function checkoutPull(root: string, p: PullCheckout, auth: string, remote = remoteOf(p)): Promise<string> {
  const { repo, commit } = await fetchPull(root, p, auth, remote);
  const tree = worktreeDir(root, p);
  if (existsSync(tree)) await git(tree, ["checkout", "--quiet", "--detach", "--force", commit]);
  else await git(repo, ["worktree", "add", "--quiet", "--detach", "--force", tree, commit]);
  return tree;
}

/**
 * Your own pull request's source branch in a worktree for fixing it (plan M6, YP3; decision 0023): a local branch of
 * the same name at the PR's head, which a fix session commits on. A second fix reuses the worktree as it is, so commits
 * not pushed yet stay. The clone has no remote, so nothing in the worktree can push.
 */
export async function checkoutFix(root: string, p: PullCheckout, auth: string, remote = remoteOf(p)): Promise<string> {
  const tree = fixDir(root, p);
  if (existsSync(tree)) return tree;
  const { repo, commit } = await fetchPull(root, p, auth, remote);
  // A fix worktree deleted by hand still holds its branch until git forgets it.
  await git(repo, ["worktree", "prune"]);
  const branch = (await git(repo, ["branch", "--list", p.source])).trim() !== "";
  // A branch left by an earlier fix worktree keeps its commits; a new one starts at the PR's head.
  if (branch) await git(repo, ["worktree", "add", "--quiet", tree, p.source]);
  else await git(repo, ["worktree", "add", "--quiet", "-b", p.source, tree, commit]);
  return tree;
}

/** The pull request's source branch fetched into the clone (made on first use): the clone, and the commit to use. */
async function fetchPull(root: string, p: PullCheckout, auth: string, remote: string) {
  const repo = repoDir(root, p);
  if (!existsSync(join(repo, ".git"))) {
    await mkdir(repo, { recursive: true });
    await git(repo, ["init", "--quiet"]);
  }
  const ref = `refs/kladler/pulls/${p.id}`;
  // Fetched by URL each time, so the clone keeps no remote and no sign-in.
  await git(repo, ["fetch", "--quiet", "--no-tags", remote, `+refs/heads/${p.source}:${ref}`], signedIn(auth));
  // The tip unless the inbox's commit is still there: a force-push since the last sync leaves it behind.
  const seen =
    p.head &&
    (await git(repo, ["cat-file", "-e", `${p.head}^{commit}`]).then(
      () => true,
      () => false,
    ));
  const commit = seen && p.head ? p.head : (await git(repo, ["rev-parse", ref])).trim();
  return { repo, commit };
}

/** Removes the worktrees of pull requests no longer in the inbox; the clones stay for the next ones. */
export async function pruneCheckouts(root: string, open: PullCheckout[]): Promise<void> {
  const keep = new Set(open.map((p) => worktreeDir(root, p)));
  if (!existsSync(root)) return;
  // Folders only: Finder leaves .DS_Store files beside them.
  const folders = async (dir: string) =>
    (await readdir(dir, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  for (const org of await folders(root)) {
    for (const name of await folders(join(root, org))) {
      const match = /^(.+)-pr-\d+$/.exec(name);
      const tree = join(root, org, name);
      if (match?.[1] && !keep.has(tree)) {
        await git(join(root, org, match[1]), ["worktree", "remove", "--force", tree]);
      }
    }
  }
}
