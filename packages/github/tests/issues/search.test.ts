import { expect, it } from "vitest";
import { searchIssues } from "../../src/issues/search.js";

const list = (...nodes: unknown[]) => ({ nodes });
const issue = (number: number, name = "web") => ({
  ...{ number, title: `Issue ${number}`, state: "OPEN", issueType: null, status: null, milestone: null, parent: null },
  repository: { name, owner: { login: "harbor" } },
  ...{
    closedByPullRequestsReferences: list(),
    assignees: list(),
    url: `https://github.com/harbor/${name}/issues/${number}`,
  },
  ...{ createdAt: "2026-12-01T09:00:00Z", updatedAt: "2026-12-02T09:00:00Z" },
});
const ANY = { words: "", order: "created", done: false } as const;

/** GitHub standing in: a search finds `found`, and a number is an issue of `numbered` in each repository. */
function github(found: object[], numbered: (object | null)[] = []) {
  const asked: { query: string; variables: Record<string, string> }[] = [];
  const get = (async (_url: string, init: RequestInit) => {
    const ask = JSON.parse(String(init.body));
    asked.push(ask);
    const viewer = { login: "sam-l" };
    if (!ask.query.includes("search("))
      return Response.json({
        data: { viewer, ...Object.fromEntries(numbered.map((i, n) => [`r${n}`, i && { issue: i }])) },
        errors: [{ message: "Could not resolve to an Issue" }],
      });
    const search = { issueCount: 31, pageInfo: { hasNextPage: true, endCursor: "p2" }, nodes: found };
    return Response.json({ data: { viewer, search, old: { issueCount: 4 } } });
  }) as unknown as typeof fetch;
  return { asked, get };
}

it("finds every open issue of the repositories you track, the newest first", async () => {
  const { asked, get } = github([issue(9), issue(4, "api")]);
  const found = await searchIssues(["harbor/web", "harbor/api"], ANY, null, "made-up", get);
  expect(asked[0]?.variables.search).toBe("is:issue (repo:harbor/web OR repo:harbor/api) is:open sort:created-desc");
  // GitHub answers a plain search with brackets in it with nothing, and no error.
  expect(asked[0]?.query.match(/type: \w+/g)).toEqual(["type: ISSUE_ADVANCED", "type: ISSUE_ADVANCED"]);
  expect(found).toMatchObject({ total: 31, old: 4, next: "p2", missing: [] });
  expect(found.items.map((i) => [i.organization, i.id])).toEqual([
    ["harbor/web", 9],
    ["harbor/api", 4],
  ]);
});

it("takes what you type for words only, in open and done issues of those repositories alone", async () => {
  const { asked, get } = github([]);
  const search = { words: 'repo:other/secret "paste', order: "changed", done: false } as const;
  expect((await searchIssues(["harbor/web"], search, null, "made-up", get)).old).toBeNull();
  expect(asked[0]?.variables.search).toBe(
    'is:issue (repo:harbor/web) "repo:other/secret" "paste" in:title sort:updated-desc',
  );
});

it("finds an issue by its number in each repository, once", async () => {
  const { get } = github([issue(9)], [issue(9), issue(9, "api"), null]);
  const names = ["harbor/web", "harbor/api", "harbor/old"];
  const found = await searchIssues(names, { ...ANY, words: "#9" }, null, "made-up", get);
  expect(found.items.map((i) => i.organization)).toEqual(["harbor/api", "harbor/web"]);
  expect(found).toMatchObject({ total: 32, missing: [] });
});

it("asks nothing while you track no repository", async () => {
  const { asked, get } = github([]);
  expect((await searchIssues([], ANY, null, "made-up", get)).items).toEqual([]);
  expect(asked).toEqual([]);
});
