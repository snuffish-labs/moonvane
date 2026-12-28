import { expect, it } from "vitest";
import { type KnownDiscussions, readDiscussions } from "../../src/waits/discussions.js";

const NOW = new Date("2026-12-20T12:00:00Z");
const by = (login: string, body: string, day: number, extra: object = {}) => ({
  fullDatabaseId: String(day),
  body,
  createdAt: `2026-12-${String(day).padStart(2, "0")}T09:00:00Z`,
  lastEditedAt: null,
  author: { login, name: null },
  ...extra,
});
const item = (number: number, comments: object[], extra: object = {}) => ({
  __typename: "Issue",
  id: `I${number}`,
  number,
  title: `Issue ${number}`,
  url: `https://github.com/harbor/web/issues/${number}`,
  body: "",
  createdAt: "2026-12-01T09:00:00Z",
  updatedAt: "2026-12-18T09:00:00Z",
  author: { login: "mira-k" },
  repository: { databaseId: 501, name: "web", owner: { login: "harbor" } },
  issueType: { name: "Bug" },
  comments: { nodes: comments },
  ...extra,
});
const pull = (number: number, comments: object[], threads: object[][] = [], reviews: object[] = []) =>
  item(number, comments, {
    __typename: "PullRequest",
    reviews: { nodes: reviews },
    reviewThreads: { nodes: threads.map((said) => ({ comments: { nodes: said } })) },
  });

/** GitHub standing in: every search finds all of `items`. */
function github(items: ReturnType<typeof item>[]) {
  const searches: string[] = [];
  const read: string[][] = [];
  const get = (async (_url: string, init: RequestInit) => {
    const { variables } = JSON.parse(String(init.body));
    if (variables.search) {
      searches.push(variables.search);
      return Response.json({ data: { search: { pageInfo: { hasNextPage: false }, nodes: items } } });
    }
    read.push(variables.ids);
    return Response.json({ data: { nodes: items.filter((i) => variables.ids.includes(i.id)) } });
  }) as unknown as typeof fetch;
  return { searches, read, get };
}
const reading = (get: typeof fetch, known: KnownDiscussions = new Map(), tracked = ["501"], me = "sam-l") =>
  readDiscussions(tracked, me, "made-up", get, known, NOW);
const only = async (one: ReturnType<typeof item>) => (await reading(github([one]).get)).discussions[0];

it("reads where you are mentioned and the discussions on your issues, in the repositories you track", async () => {
  const elsewhere = { repository: { databaseId: 777, name: "old", owner: { login: "harbor" } } };
  const { searches, get } = github([
    item(1, [by("mira-k", "Does the @sam-l **retry** stop?", 12)]),
    item(2, [by("mira-k", "@sam-l?", 13)], elsewhere),
    item(3, [by("mira-k", "Done.", 14)]),
  ]);
  const { discussions, missing } = await reading(get);
  expect(searches).toEqual([
    "archived:false sort:updated-desc is:issue mentions:@me updated:>=2026-11-20",
    "archived:false sort:updated-desc is:pr mentions:@me updated:>=2026-11-20",
    "archived:false sort:updated-desc is:issue is:open assignee:@me comments:>0",
  ]);
  expect(discussions.map((d) => [d.id, d.waits])).toEqual([
    [3, "nobody"],
    [1, "you"],
  ]);
  expect(discussions[1]).toMatchObject({
    ...{ organization: "harbor/web", project: "web", repositoryId: "501", type: "Bug", title: "Issue 1" },
    comment: { id: 12, author: { id: "mira-k", name: "mira-k" }, text: "Does the @sam-l retry stop?" },
    url: "https://github.com/harbor/web/issues/1",
  });
  expect(missing).toEqual([]);
});

it("knows a name that a company manages, which has a _", async () => {
  const { get } = github([item(1, [by("mira-k", "@sam-l_harbor can you look?", 12)])]);
  expect((await reading(get, new Map(), ["501"], "sam-l_harbor")).discussions[0]).toMatchObject({ waits: "you" });
  expect((await reading(get, new Map(), ["501"], "sam-l")).discussions[0]).toMatchObject({ waits: "nobody" });
});

it("waits for you until you write", async () => {
  const asked = by("mira-k", "@sam-l can you look?", 12);
  expect(await only(item(1, [asked]))).toMatchObject({ waits: "you" });
  expect(await only(item(1, [asked, by("sam-l", "Yes.", 13)]))).toMatchObject({ waits: "nobody" });
  expect(await only(item(1, [asked, by("sam-l", "Which one?", 13)]))).toMatchObject({ waits: "others" });
});

it("counts the text an issue was opened with", async () => {
  expect(await only(item(1, [], { body: "Ping @Sam-L" }))).toMatchObject({
    waits: "you",
    comment: { id: 0, author: { name: "mira-k" }, created: "2026-12-01T09:00:00Z" },
  });
  expect(await only(item(1, [], { body: "Nobody named" }))).toBeUndefined();
});

it.each([
  ["another's name that starts as yours", "@sam-lind and @sam-l-2"],
  ["an address", "write to me@sam-l.example or see example.com/@sam-l"],
  ["a team", "@sam-l/reviewers"],
  ["code", "`@sam-l`\n```\n@sam-l\n```"],
  ["a quote", "> @sam-l can you look?\n\nI did."],
  ["what doesn't show", "<!-- @sam-l -->Fixed."],
])("takes no mention from %s", async (_, body) => {
  expect(await only(item(1, [by("mira-k", body, 12)]))).toMatchObject({ waits: "nobody" });
});

it("asks for a thread on a pull request's code to be answered in that thread", async () => {
  const asked = by("mira-k", "@sam-l why two?", 12);
  const waits = await only(pull(4, [by("sam-l", "Pushed.", 14)], [[asked], [by("mira-k", "Nice", 13)]]));
  expect(waits).toMatchObject({ pull: true, type: "Pull request", waits: "you", comment: { id: 12 } });
  expect(waits?.comments.map((c) => c.id)).toEqual([12, 13, 14]);
  expect(await only(pull(4, [], [[asked, by("sam-l", "One each.", 13)]]))).toBeUndefined();
});

it("takes a review as an answer to a pull request's conversation, once it is sent", async () => {
  const asked = by("mira-k", "@sam-l please review", 12);
  const review = (state: string) => ({
    ...by("sam-l", "", 13),
    createdAt: undefined,
    submittedAt: "2026-12-13T09:00:00Z",
    state,
  });
  expect(await only(pull(4, [asked], [], [review("APPROVED")]))).toBeUndefined();
  expect(await only(pull(4, [asked], [], [review("PENDING")]))).toMatchObject({ waits: "you" });
});

it("reads again only what changed or waits for you", async () => {
  const known: KnownDiscussions = new Map();
  const quiet = item(1, [by("mira-k", "Done.", 12)]);
  const waits = item(2, [by("mira-k", "@sam-l?", 12)]);
  const first = github([quiet, waits]);
  await reading(first.get, known);
  expect(first.read).toEqual([["I1", "I2"]]);
  const again = github([quiet, waits]);
  expect((await reading(again.get, known)).discussions).toHaveLength(2);
  expect(again.read).toEqual([["I2"]]);
  const changed = github([{ ...quiet, updatedAt: "2026-12-19T09:00:00Z" }]);
  expect((await reading(changed.get, known)).discussions.map((d) => d.id)).toEqual([1]);
  expect(changed.read).toEqual([["I1"]]);
});

it("asks GitHub nothing while you track no repository", async () => {
  const { searches, get } = github([]);
  expect(await reading(get, new Map(), [])).toEqual({ discussions: [], missing: [] });
  expect(searches).toEqual([]);
});
