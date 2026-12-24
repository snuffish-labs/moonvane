// What Run in cloud needs of a folder before claude.ai opens (decision 1546): whether its repository is one a cloud
// session can clone, and what of the folder's work the cloud won't have. No Electron import, so tests read real folders.

import { git } from "@moonvane/core/diff";
import { azureName, cloudHost } from "../../shared/cloud-host.js";
import { azureRepoOf } from "../plans/phase-checks.js";
import { inGit } from "../sessions/session-folder.js";

/** A repository a cloud session can clone, and where a cloud session on it starts. */
export type CloudRepository = {
  /** `owner/name` on GitHub, or `dev.azure.com/organization/project/repository` (`cloudHost`). */
  repository: string;
  /**
   * The branch a cloud session starts from, the repository's default as this clone last saw it, and how many commits here
   * it doesn't have. Null where the clone doesn't know the default branch.
   */
  from: { branch: string; ahead: number } | null;
};

/** Where a cloud session gets its code, before why this folder can't give it. */
const TAKES = "A cloud session clones from GitHub or Azure DevOps";

/** Whether claude.ai can run a session on a folder's repository; `refused` says why not, as a sentence. */
export type CloudStart = CloudRepository | { refused: string };

/** An origin's address as `host/path`, without a user, a password or `.git`; null for a path on this computer. */
function placeOf(address: string): { host: string; path: string } | null {
  const url = address.includes("://") ? URL.parse(address) : null;
  const scp = url ? null : /^(?:[^@/]+@)?([^:/@]{2,}):(.+)$/.exec(address);
  const host = url?.hostname ?? scp?.[1];
  const path = url?.pathname ?? scp?.[2];
  if (!host || path === undefined) return null;
  return { host: host.toLowerCase(), path: path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "") };
}

/**
 * Reads `cwd` for Run in cloud. Where git fails, its error is the reason, so the rest of what home reads of the folder
 * still shows.
 */
export async function readCloudStart(cwd: string): Promise<CloudStart> {
  if (!inGit(cwd)) return { refused: `${TAKES}, and this folder isn't a git repository.` };
  try {
    return await startOf(cwd);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // git's own sentence, where it gave one: lines of usage can follow it.
    const said = /fatal: .*/.exec(message)?.[0] ?? message.trim().split("\n").at(-1);
    return { refused: `git couldn't read this folder's repository: ${said}` };
  }
}

/** The name of the repository at `address`; null where it is neither on GitHub nor on Azure DevOps. */
function repositoryAt(address: string): string | null {
  const azure = azureRepoOf(address);
  if (azure) return azureName(azure);
  const place = placeOf(address);
  return place?.host === "github.com" && /^[^/]+\/[^/]+$/.test(place.path) ? place.path : null;
}

async function startOf(cwd: string): Promise<CloudStart> {
  const remotes = (await git(cwd, ["remote"])).split("\n");
  if (!remotes.includes("origin")) return { refused: `${TAKES}, and this folder has no origin.` };
  const address = (await git(cwd, ["remote", "get-url", "origin"])).trim();
  const repository = repositoryAt(address);
  if (repository === null) {
    const place = placeOf(address);
    const origin = place ? `${place.host}/${place.path}` : "a folder on this computer";
    return { refused: `${TAKES}, and its origin is ${origin}.` };
  }
  // Empty, without an error, where the clone was never told origin's default branch.
  const head = (await git(cwd, ["for-each-ref", "--format=%(symref:short)", "refs/remotes/origin/HEAD"])).trim();
  if (!head) return { repository, from: null };
  const ahead = Number((await git(cwd, ["rev-list", "--count", `${head}..HEAD`])).trim());
  return { repository, from: { branch: head.replace(/^origin\//, ""), ahead } };
}

/** The branches under `claude/` that the clone knows on origin, as of its last fetch. */
export async function claudeBranches(cwd: string): Promise<string[]> {
  const refs = await git(cwd, ["for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes/origin/claude"]);
  return refs.split("\n").filter((name) => name !== "");
}

// claude.ai's page on the link names no limit; servers commonly refuse an address over 8 KB, and by then the task is
// out of the message box.
const LINK_MAX = 8000;

/**
 * The documented address that opens claude.ai with a task and its repository filled in, for the user to send. The link
 * takes repositories on GitHub alone, so for one on Azure DevOps the task says where it is. Throws on a task too long
 * for an address.
 */
export function cloudLink(repository: string, task: string): string {
  const link = new URL("https://claude.ai/code");
  link.searchParams.set("prompt", task);
  if (cloudHost(repository) === "GitHub") link.searchParams.set("repositories", repository);
  if (link.href.length > LINK_MAX)
    throw new Error(
      `The task is too long for claude.ai's link: ${link.href.length.toLocaleString("en")} characters, and it takes ${LINK_MAX.toLocaleString("en")}. Shorten it, or run it on this computer.`,
    );
  return link.href;
}
