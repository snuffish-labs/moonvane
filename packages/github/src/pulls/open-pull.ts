// Opening a draft pull request from a branch that is on GitHub (plan OP3). Beside post.ts, merge.ts and issue-write.ts it
// writes to GitHub; nothing may call it but your press on a button. No Electron import: callers pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import type { PullKey } from "@moonvane/pulls";
import type { Pull } from "@moonvane/pulls/protocol";
import { inside } from "../api/parts.js";
import { isNo, Refused, send, urlOf } from "./post.js";

/** What it is opened with; branches without `refs/heads/`, both in this repository. */
export type DraftPull = Pick<Pull, "organization" | "repository" | "source" | "target" | "title"> & {
  description: string;
  /** Open it ready for review, not as a draft: only once `NoDrafts` was said, and you pressed the button that says so. */
  ready?: true;
};

/** The repository allows no drafts, so nothing was opened. */
export class NoDrafts extends Error {}

/** `already`: it was open before, with other words than these. `node`: its id in GraphQL. */
export type OpenedPull = { pull: PullKey; already: boolean; node: string };

/** The most GitHub takes of each. */
const TITLE_CHARS = 256;
const DESCRIPTION_CHARS = 65_536;

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

/** Where the repository is now: `origin` can still say where it was, and GitHub finds a branch's by the owner it has. */
export async function placeOf(ask: Pick<Pull, "organization" | "repository">, token: string, get: typeof fetch) {
  const said = inside(await send(urlOf(ask), null, token, get));
  // Only a fork has one: where its pull requests most often go.
  return { ...placeIn(said), parent: isObject(said.parent) ? placeIn(said.parent) : null };
}

function placeIn({ id, name: repository, owner }: Record<string, unknown>) {
  const { login: organization } = inside(owner);
  if (typeof id !== "number" || typeof repository !== "string" || typeof organization !== "string")
    throw new Error("GitHub sent a repository that can't be read");
  return { organization, repository, repositoryId: String(id) };
}

/** Opens it, as a draft unless `ready`, or gives the one that is open from that branch into that target already. */
export async function openDraft(ask: DraftPull, token: string, get: typeof fetch): Promise<OpenedPull> {
  const { source, target, title, description, ready } = ask;
  const { organization, repository, repositoryId } = await placeOf(ask, token, get);
  const name = `${organization}/${repository}`;
  const url = urlOf({ organization, repository });
  const isIn = (data: unknown): Omit<OpenedPull, "already"> => {
    const { number: id, node_id: node } = inside(data);
    if (typeof id !== "number" || typeof node !== "string")
      throw new Error("GitHub didn't say which pull request it opened");
    return { pull: { organization, repositoryId, id }, node };
  };
  const openNow = async (): Promise<Omit<OpenedPull, "already"> | null> => {
    const query = new URLSearchParams({ state: "open", head: `${organization}:${source}`, base: target });
    const found = await send(`${url}/pulls?${query}`, null, token, get);
    if (!Array.isArray(found)) throw new Error("GitHub sent no pull requests");
    return found.length === 0 ? null : isIn(found[0]);
  };
  const isThere = (branch: string): Promise<boolean> =>
    send(`${url}/branches/${encodeURIComponent(branch)}`, null, token, get).then(
      () => true,
      // A token that may not read branches is refused too, and says nothing of this one.
      (err: unknown) => !(err instanceof Refused && /not found/i.test(err.message)),
    );
  /** GitHub says only that a branch it doesn't have is "invalid". */
  const whyNot = async (said: string): Promise<string> => {
    for (const branch of [source, target])
      if (!(await isThere(branch))) return `GitHub has no branch ${branch} in ${name}, so no pull request was opened.`;
    return `${said}. No pull request was opened in ${name}.`;
  };
  const there = await openNow();
  if (there) return { ...there, already: true };
  const body = {
    ...{ head: source, base: target, draft: ready !== true },
    ...{ title: cut(title, TITLE_CHARS), body: cut(description, DESCRIPTION_CHARS) },
  };
  try {
    return { ...isIn(await send(`${url}/pulls`, body, token, get)), already: false };
  } catch (err) {
    // Its answer can have been lost on the way, or someone opened one meanwhile.
    const arrived = await openNow().catch(() => null);
    if (arrived) return { ...arrived, already: err instanceof Refused };
    if (err instanceof Refused && /draft pull requests are not supported/i.test(err.message))
      throw new NoDrafts(`${name} doesn't allow draft pull requests, so none was opened.`, { cause: err });
    if (err instanceof Refused) throw new Error(await whyNot(err.message), { cause: err });
    if (isNo(err)) throw err;
    const said = err instanceof Error ? err.message : String(err);
    throw new Error(`${said}: GitHub didn't answer, so the pull request may be open. Look in ${name} first.`, {
      cause: err,
    });
  }
}
