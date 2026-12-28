// The repositories you can choose to track (plan GH2): your own, those you were added to and your organizations'.

import { pagesOf } from "../api/rest.js";
import type { Repositories, Repository } from "../protocol.js";

function repositoryOf(repo: Record<string, unknown>): Repository {
  const { id, full_name: name, pushed_at: pushed, created_at: created } = repo;
  if (typeof id !== "number" || typeof name !== "string" || typeof created !== "string")
    throw new Error("GitHub sent a repository that can't be read");
  // Nobody has pushed to an empty one.
  return { id: String(id), name, pushed: typeof pushed === "string" ? pushed : created };
}

/** The last pushed to first, every page. An archived one is left out: nothing in it can change. */
export async function readRepositories(token: string, get: typeof fetch): Promise<Repositories> {
  const repositories: Repository[] = [];
  let hidden = false;
  for await (const { items, headers } of pagesOf("/user/repos?sort=pushed", token, get)) {
    hidden ||= headers.get("x-github-sso")?.startsWith("partial-results") === true;
    repositories.push(...items.filter((repo) => repo.archived !== true).map(repositoryOf));
  }
  return { repositories, hidden };
}
