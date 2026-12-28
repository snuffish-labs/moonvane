// The pull request of a branch, asked now, for the strip over a session's chat (plan OP5): a read, whether you track the
// repository or not. No Electron import: callers pass `fetch` in.

import type { PullKey } from "@moonvane/pulls";
import type { Pull } from "@moonvane/pulls/protocol";
import { commit, inside } from "../api/parts.js";
import { placeOf } from "./open-pull.js";
import { send, urlOf } from "./post.js";

export type BranchOf = Pick<Pull, "organization" | "repository" | "source">;

/** With its latest commit; `repository`: where it is, `owner/name`; `ended` once it was merged or closed. */
export type PullOf = { key: PullKey; repository: string; draft: boolean; head: string; ended: boolean };

type Place = Awaited<ReturnType<typeof placeOf>>;

/** The pull requests in `into` from the branch of the repository `owner` has. */
async function pullsIn(
  into: NonNullable<Place["parent"]>,
  owner: string,
  source: string,
  ...by: [string, typeof fetch]
) {
  const { organization, repository, repositoryId } = into;
  const query = new URLSearchParams({
    ...{ state: "all", head: `${owner}:${source}` },
    ...{ sort: "created", direction: "desc", per_page: "100" },
  });
  const found = await send(`${urlOf(into)}/pulls?${query}`, null, ...by);
  if (!Array.isArray(found)) throw new Error("GitHub sent no pull requests");
  return found.map((pull) => {
    const { number: id, draft, state, head, created_at: created } = inside(pull);
    if (typeof id !== "number") throw new Error("GitHub sent a pull request without its number");
    const its = { key: { organization, repositoryId, id }, repository: `${organization}/${repository}` };
    return {
      at: Date.parse(String(created)),
      pull: { ...its, draft: draft === true, head: commit(inside(head).sha), ended: state !== "open" },
    };
  });
}

/**
 * The branch's open pull request, else the newest that was merged or closed; null when it never had one. That of a fork
 * is looked for in the repository it was forked from too.
 */
export async function pullFrom(branch: BranchOf, token: string, get: typeof fetch): Promise<PullOf | null> {
  const place = await placeOf(branch, token, get);
  const places = place.parent ? [place, place.parent] : [place];
  const from = (into: (typeof places)[number]) => pullsIn(into, place.organization, branch.source, token, get);
  const pulls = (await Promise.all(places.map(from))).flat().toSorted((a, b) => b.at - a.at);
  return (pulls.find((p) => !p.pull.ended) ?? pulls[0])?.pull ?? null;
}
