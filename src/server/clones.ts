// Puts a repository on the server and takes one off. It runs as the service's user, whose sign-ins git uses.

import { type ExecFileException, execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Deletes } from "@moonvane/core/server-control";
import { onDisk, remoteAt, repositoryIn } from "../main/sessions/repository.js";
import { leftInOne, repositoriesIn, repositoryNamed, treesIn } from "./repositories.js";

/** A big repository takes long, and one that hangs must not hold up the command for good. */
const CLONES_MS = 30 * 60_000;

type Source = { url: string; name: string; signIn?: string };

/** Where `address` is cloned from, and the `owner/name` it gets here. */
export function sourceOf(address: string): Source {
  const said = address.trim();
  const at = remoteAt(/^[\w.-]+\/[\w.-]+$/.test(said) ? `https://github.com/${said}` : said);
  const [host, ...parts] = at?.repository.id.split("/") ?? [];
  const names = at
    ? parts.slice(-2)
    : said
        .replace(/\/+$/, "")
        .replace(/\.git$/i, "")
        .split(/[/:]/)
        .slice(-2);
  const [owner = "", repository = ""] = names.map((name) => name.replace(/\s+/g, "-"));
  // One of only dots would be a folder over the repositories.
  if (![owner, repository].every((name) => /[^.]/.test(name)))
    throw new Error(`"${said}" isn't a repository's address. Give one such as https://github.com/acme/shop-web.`);
  const name = `${owner}/${repository}`;
  // Over HTTPS, as the sign-ins here are for that, and without a token that you copied along.
  if (host === "github.com") return { url: `https://github.com/${parts.join("/")}.git`, name, signIn: "github" };
  if (!host) return { url: said, name };
  const [organization = "", project = "", inProject = ""] = parts.map(encodeURIComponent);
  return { url: `https://dev.azure.com/${organization}/${project}/_git/${inProject}`, name, signIn: "azure" };
}

function whyNot({ killed, stderr = "", message }: ExecFileException, { signIn }: Source): Error {
  if (killed) return new Error(`git took longer than ${CLONES_MS / 60_000} minutes, so it was stopped.`);
  const said = `${stderr}`.trim() || message;
  const mayBeSignIn = signIn && /could not read Username|Authentication failed|not found|TF401019/i.test(said);
  return new Error(
    mayBeSignIn
      ? `${said}\nIf it is private, sign the server in: \`moonvane --remote-control sign-in ${signIn}\`.`
      : said,
  );
}

const ASIDE = ".cloning-";

/** Deletes the halves that clones left in `folder` when the host ended during them. For its start, when none is under way. */
export function clearHalves(folder: string): void {
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder).filter((name) => name.startsWith(ASIDE)))
    rmSync(join(folder, name), { recursive: true, force: true });
}

/** Clones `address` into `folder`, and gives the name it has there. */
export async function cloneInto(folder: string, address: string): Promise<string> {
  const source = sourceOf(address);
  const to = join(folder, source.name);
  const there = repositoriesIn(folder).find((name) => name.toLowerCase() === source.name.toLowerCase());
  if (there) throw new Error(`The server already has ${there}.`);
  if (existsSync(to)) throw new Error(`${to} is in the way.`);
  mkdirSync(folder, { recursive: true });
  // Aside until it is whole, so no session starts in half of it.
  const aside = mkdtempSync(join(folder, ASIDE));
  try {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
    await promisify(execFile)("git", ["clone", "--quiet", "--", source.url, aside], { env, timeout: CLONES_MS }).catch(
      (err: ExecFileException) => {
        throw whyNot(err, source);
      },
    );
    // A temporary folder is closed to others, and a clone isn't.
    chmodSync(aside, 0o755);
    mkdirSync(dirname(to), { recursive: true });
    renameSync(aside, to);
  } finally {
    await rm(aside, { recursive: true, force: true });
  }
  return source.name;
}

/**
 * Takes the repository that `said` names off `folder`, with its worktrees, once you are `sure`. It says what only the
 * server has of it either way. `working`: the folders of the sessions that run.
 */
export async function deleteFrom(
  folder: string,
  { repository: said, sure }: { repository: string; sure: boolean },
  working: readonly string[],
): Promise<Deletes> {
  const repository = repositoryNamed(said, folder);
  const repo = join(folder, repository);
  const here = working.filter((cwd) => repositoryIn(cwd) === onDisk(repo)).length;
  if (here > 0)
    throw new Error(`${here === 1 ? "A session works" : `${here} sessions work`} in ${repository}. Stop that first.`);
  const left = await leftInOne(repo);
  if (!sure) return { repository, left, done: false };
  // Where git can't be read, `left` says so, and what is known to go is the clone.
  for (const tree of [...(await treesIn(repo).catch(() => [])), repo]) await rm(tree, { recursive: true, force: true });
  return { repository, left, done: true };
}
