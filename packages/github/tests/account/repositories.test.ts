import { expect, it } from "vitest";
import { readRepositories } from "../../src/account/repositories.js";

const repo = (id: number, extra: object = {}) => ({
  id,
  full_name: `harbor/r${id}`,
  created_at: "2026-01-01T00:00:00Z",
  pushed_at: "2026-12-01T00:00:00Z",
  archived: false,
  ...extra,
});
const pages =
  (all: unknown[][], headers: Record<string, string> = {}) =>
  async (url: string) => {
    const page = Number(new URL(url).searchParams.get("page"));
    const link = page < all.length ? { link: `<https://api.github.com/user/repos?page=${page + 1}>; rel="next"` } : {};
    return Response.json(all[page - 1], { headers: { ...headers, ...link } });
  };
const read = (all: unknown[][], headers?: Record<string, string>) =>
  readRepositories("t", pages(all, headers) as unknown as typeof fetch);

it("lists the repositories of every page, also after a short one, without the archived ones", async () => {
  // GitHub leaves out of a page what an organization keeps back.
  const first = Array.from({ length: 93 }, (_, i) => repo(i + 1));
  const { repositories, hidden } = await read([first, [repo(101), repo(102, { archived: true })]]);
  expect(repositories).toHaveLength(94);
  expect(repositories[93]).toEqual({ id: "101", name: "harbor/r101", pushed: "2026-12-01T00:00:00Z" });
  expect(hidden).toBe(false);
});

it("dates one that nobody has pushed to by when it was made", async () => {
  expect((await read([[repo(1, { pushed_at: null })]])).repositories[0]?.pushed).toBe("2026-01-01T00:00:00Z");
});

it("says when an organization keeps its repositories back until you sign in there", async () => {
  expect((await read([[repo(1)]], { "x-github-sso": "partial-results; organizations=7" })).hidden).toBe(true);
});

it("refuses an answer that isn't a list of repositories", async () => {
  await expect(readRepositories("t", (async () => Response.json({})) as typeof fetch)).rejects.toThrow("no list");
  await expect(read([[{ id: 1 }]])).rejects.toThrow("can't be read");
});
