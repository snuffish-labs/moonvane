// Which repository a past session's folder belongs to, for History and the Decision Log. It reads git's
// own files instead of running git: History asks for hundreds of folders at once.

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { inAzure, onGitHub, type Place, placeOfPull, repositoryIn as repositoryInProject } from "../../shared/place.js";

/** What `<folder>/.git` says the repository's root is, or null when `folder` is no checkout. */
function rootAt(folder: string): string | null {
  const dotGit = join(folder, ".git");
  if (!existsSync(dotGit)) return null;
  if (statSync(dotGit).isDirectory()) return folder;
  // A worktree's `.git` is a file naming `<repository>/.git/worktrees/<name>`. A submodule's names no worktree, and is
  // a repository of its own.
  const gitDir = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
  const common = gitDir && /^(.+)[\\/]worktrees[\\/][^\\/]+$/.exec(resolve(folder, gitDir.trim()))?.[1];
  if (!common) return folder;
  return basename(common) === ".git" ? dirname(common) : common;
}

/** The top of the checkout `cwd` is in: its repository's own folder or one of its worktrees; `cwd` itself outside git. */
export function checkoutOf(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    if (existsSync(join(folder, ".git"))) return folder;
    if (dirname(folder) === folder) return cwd;
  }
}

/**
 * The root of the repository `cwd` is in, a git worktree counted as the repository it was made from. A folder that is
 * gone goes by the nearest one above it, so a removed worktree inside its repository still belongs there. Outside any
 * repository it is `cwd` itself.
 */
export function repositoryOf(cwd: string): string {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const root = rootAt(folder);
    if (root) return root;
    if (dirname(folder) === folder) return cwd;
  }
}

/** A folder's path as git writes it, so one opened through a link is the same repository; as given when it is gone. */
export const onDisk = (path: string): string => (existsSync(path) ? realpathSync(path) : path);

/** `repositoryOf` with links followed, so two folders of one repository always give the same path. */
export const repositoryIn = (folder: string): string => onDisk(repositoryOf(onDisk(folder)));

const ADO_REMOTE_PATTERNS = [
  /dev\.azure\.com\/([^/]+)\/[^/]+\/_git\/([^/\s]+)$/i,
  /([^/@.]+)\.visualstudio\.com\/(?:[^/]+\/)?_git\/([^/\s]+)$/i,
  /ssh\.dev\.azure\.com:v3\/([^/]+)\/[^/]+\/([^/\s]+)$/i,
];

function urlMatchesAdo(raw: string, org: string, repo: string): boolean {
  const clean = raw.trim().replace(/\.git$/i, "");
  for (const pattern of ADO_REMOTE_PATTERNS) {
    const match = pattern.exec(clean);
    if (
      match &&
      decodeURIComponent(match[1] ?? "").toLowerCase() === org &&
      decodeURIComponent(match[2] ?? "").toLowerCase() === repo
    )
      return true;
  }
  return false;
}

/** Where a repository's settings are: a bare one is its own git folder, and a submodule's `.git` is a file that names it. */
export function configOf(repoRoot: string): string {
  const dotGit = join(repoRoot, ".git");
  if (!existsSync(dotGit)) return join(repoRoot, "config");
  if (statSync(dotGit).isDirectory()) return join(dotGit, "config");
  const gitDir = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1] ?? "";
  return join(resolve(repoRoot, gitDir.trim()), "config");
}

/** The addresses of a repository's remotes, `origin` first; none when git's settings can't be read. */
export function remotesOf(repoRoot: string): string[] {
  const cfg = configOf(repoRoot);
  if (!existsSync(cfg)) return [];
  let text: string;
  try {
    text = readFileSync(cfg, "utf8");
  } catch {
    return [];
  }
  // A submodule has its address there too, and is another repository.
  const remotes = text.split(/^(?=\s*\[)/m).filter((section) => /^\s*\[remote\s/i.test(section));
  const isOrigin = (section: string) => /^\s*\[remote "origin"\]/i.test(section);
  const sorted = [...remotes.filter(isOrigin), ...remotes.filter((r) => !isOrigin(r))];
  return sorted.flatMap((r) => [...r.matchAll(/^\s*url\s*=\s*(.+)$/gim)].map((m) => (m[1] ?? "").trim()));
}

const AZURE_PROJECTS = [
  // A project's first repository has its name, and the address then may say it once.
  /dev\.azure\.com\/([^/]+)\/(?:([^/]+)\/)?_git\/([^/\s]+)$/i,
  /([^/@.]+)\.visualstudio\.com\/(?:DefaultCollection\/)?(?:([^/]+)\/)?_git\/([^/\s]+)$/i,
  /(?:ssh\.dev\.azure|vs-ssh\.visualstudio)\.com:v3\/([^/]+)\/([^/]+)\/([^/\s]+)$/i,
];

/**
 * Where a remote's address leads: a repository on GitHub or a project in Azure DevOps, and the repository itself; null
 * for anywhere else.
 */
export function remoteAt(url: string): { place: Place; repository: Place } | null {
  const [, owner, repository] = GITHUB.exec(url) ?? [];
  if (owner && repository) return { place: onGitHub(owner, repository), repository: onGitHub(owner, repository) };
  for (const pattern of AZURE_PROJECTS) {
    const [, organization, project, name] = pattern.exec(url.replace(/\/+$/, "").replace(/\.git$/i, "")) ?? [];
    if (!organization || !name) continue;
    const place = inAzure(decoded(organization), decoded(project ?? name));
    return { place, repository: repositoryInProject(place, decoded(name)) };
  }
  return null;
}

/** An address's part as it reads; as it stands when a stray % makes it no such part, which is no reason to stop. */
function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** The place `cwd` is in: where its repository is pushed, or the repository itself when that is on neither host. */
export const placeOfFolder = (cwd: string): Place => whereIs(cwd).place;

/** The place `cwd` is in, and its repository there: two clones of one are the same. Outside git both are the folder. */
export function whereIs(cwd: string): { place: Place; repository: Place } {
  const root = repositoryOf(cwd);
  for (const url of remotesOf(root)) {
    const at = remoteAt(url);
    if (at) return at;
  }
  const itself = { id: root, name: basename(root).replace(/\.git$/, "") };
  return { place: itself, repository: itself };
}

/**
 * `placeOfFolder` for a past session's folder. A pull request's clone has no remote, so it is in its pull request's
 * place (`reviewed`, null for any other folder); null once no list has that.
 */
export const placeOfPast = (
  cwd: string,
  reviewed: { pull: Parameters<typeof placeOfPull>[0] | null } | null,
): Place | null => (reviewed ? reviewed.pull && placeOfPull(reviewed.pull) : placeOfFolder(cwd));

const remoteMatchesAdo = (repoRoot: string, organization: string, repository: string): boolean =>
  remotesOf(repoRoot).some((url) => urlMatchesAdo(url, organization.toLowerCase(), repository.toLowerCase()));

/** The first folder's repository that has `name`, as `owner/repository`, among its remotes on GitHub (plan GH9). */
export function folderOnGitHub(
  folders: readonly string[],
  name: string,
  isTeammates: (folder: string) => boolean,
): string | null {
  const wanted = name.toLowerCase();
  for (const root of new Set(folders.map(repositoryOf))) {
    if (!isTeammates(root) && remotesOf(root).some((url) => gitHubName(url) === wanted)) return root;
  }
  return null;
}

const GITHUB =
  /^(?:[\w+]+:\/\/)?(?:[^@/\s]+@)?(?:www\.|ssh\.)?github\.com(?::443)?[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/*$/i;

/** `owner/repository` in lower case, as its names ignore case; null when the address isn't on GitHub. */
export function gitHubName(url: string): string | null {
  const [, owner, name] = GITHUB.exec(url) ?? [];
  return owner && name ? `${owner}/${name}`.toLowerCase() : null;
}

/**
 * Finds an open session's repository root that matches `{ organization, repositoryId, repository }` when no Local
 * checkout is configured in Settings.
 */
export function openSessionFolder(
  sessions: readonly {
    cwd: string;
    stopped?: boolean;
    readOnly?: boolean;
    reviewPull?: { organization: string; repositoryId: string };
  }[],
  target: { organization: string; repositoryId: string; repository: string | null },
  isTeammates: (folder: string) => boolean,
): string | null {
  const active = sessions.filter((s) => !s.stopped && !s.readOnly && existsSync(s.cwd) && !isTeammates(s.cwd));
  for (const s of active) {
    if (s.reviewPull?.organization === target.organization && s.reviewPull.repositoryId === target.repositoryId) {
      const root = repositoryOf(s.cwd);
      if (existsSync(root) && !isTeammates(root)) return root;
    }
  }
  if (!target.repository) return null;
  for (const s of active) {
    const root = repositoryOf(s.cwd);
    if (existsSync(root) && !isTeammates(root) && remoteMatchesAdo(root, target.organization, target.repository)) {
      return root;
    }
  }
  return null;
}
