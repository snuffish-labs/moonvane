import { plainText, waiting } from "@moonvane/pulls";
import { expect, it } from "vitest";
import type { ItemComment } from "../../src/protocol.js";
import { type KnownDiscussions, nothingKnown, readDiscussions } from "../../src/waits/discussions.js";

const YOU = "11111111-1111-1111-1111-111111111111";
const ANNA = "22222222-2222-2222-2222-222222222222";

type Said = [by: string, text: string, format?: "markdown"];
type Item = { id: number; said: Said[]; mentioned?: true; changed?: number; state?: string };

const naming = (id: string) => `<div><a href="#" data-vss-mention="version:2.0,${id}">@Someone</a> `;

/** Azure DevOps with `items` in the organization shop; `refuses` says which addresses answer 503. */
function azure(items: Item[], refuses: (url: string, wiql: string) => boolean = () => false, you = () => YOU) {
  const asked: string[] = [];
  const get = (async (url: string, init?: RequestInit) => {
    asked.push(url);
    const body = init?.body ? (JSON.parse(String(init.body)) as { query?: string; ids?: number[] }) : {};
    if (!url.startsWith("https://dev.azure.com/shop/") || refuses(url, body.query ?? ""))
      return new Response("", { status: 503 });
    if (url.includes("/connectionData")) return Response.json({ authenticatedUser: { id: you() } });
    if (url.includes("/workitemtypes"))
      return Response.json({
        value: [
          {
            name: "Task",
            states: [
              { name: "Doing", category: "InProgress" },
              { name: "Released", category: "Completed" },
            ],
          },
        ],
      });
    if (body.query) {
      const mentions = body.query.includes("@RecentMentions");
      return Response.json({ workItems: items.filter((i) => mentions === (i.mentioned === true)) });
    }
    if (body.ids)
      return Response.json({
        value: items
          .filter((i) => body.ids?.includes(i.id))
          .map(({ id, said, changed = 0, state = "Doing" }) => ({
            id,
            fields: {
              "System.TeamProject": "Payments",
              "System.WorkItemType": "Task",
              "System.Title": `Item ${id}`,
              "System.State": state,
              "System.CommentCount": said.length,
              "System.ChangedDate": String(changed),
            },
          })),
      });
    const id = Number(/workItems\/(\d+)\/comments/.exec(url)?.[1]);
    const said = items.find((i) => i.id === id)?.said ?? [];
    return Response.json({
      comments: said.map(([by, text, format = "html"], at) => ({
        id: at + 1,
        text,
        format,
        createdBy: { id: by, displayName: by === YOU ? "Sam" : "Anna L." },
        createdDate: new Date(Date.UTC(2026, 11, id, at)).toISOString(),
      })),
    });
  }) as typeof fetch;
  return { get, asked };
}

const read = (get: typeof fetch, known: KnownDiscussions = nothingKnown(), organizations = ["shop"]) =>
  readDiscussions(organizations, "Basic x", get, known, new Map());

it("tells who waits for whom, and shows the comment that says so", async () => {
  const { get } = azure([
    {
      id: 1,
      mentioned: true,
      said: [
        [YOU, "Hi"],
        [ANNA, `${naming(YOU)}which language?</div>`],
        [ANNA, "No hurry"],
      ],
    },
    {
      id: 2,
      mentioned: true,
      said: [
        [ANNA, `Is @<${YOU}> on it?`, "markdown"],
        [YOU, "I am"],
      ],
    },
    {
      id: 3,
      said: [
        [ANNA, "Started"],
        [YOU, "Has legal answered?"],
      ],
    },
    { id: 4, said: [[ANNA, `Ask @<${ANNA}>`, "markdown"]] },
    { id: 5, said: [] },
  ]);
  const { items, failures } = await read(get);
  expect(failures).toEqual([]);
  expect(items.map((d) => [d.id, d.waits, d.comments.length, d.with.name, d.comment.text])).toEqual([
    [4, "nobody", 1, "Anna L.", "Ask @someone"],
    [3, "others", 2, "Anna L.", "Has legal answered?"],
    [2, "nobody", 2, "Anna L.", "I am"],
    [1, "you", 3, "Anna L.", "@Someone which language?"],
  ]);
  expect(items[3]).toMatchObject({
    title: "Item 1",
    comment: { id: 2, author: { name: "Anna L." } },
    url: "https://dev.azure.com/shop/Payments/_workitems/edit/1",
  });
});

it("stops waiting when the mention is edited away or deleted, though the item's date stays", async () => {
  const item: Item = { id: 1, mentioned: true, said: [[ANNA, `@<${YOU}> now?`, "markdown"]] };
  const { get } = azure([item]);
  const known = nothingKnown();
  expect((await read(get, known)).items[0]?.waits).toBe("you");
  item.said = [[ANNA, "Never mind"]];
  expect((await read(get, known)).items[0]?.waits).toBe("nobody");
});

it("reads a discussion again only when its item changed, or it waits for you", async () => {
  const quiet: Item = { id: 1, said: [[ANNA, "Started"]] };
  const { get, asked } = azure([quiet, { id: 2, mentioned: true, said: [[ANNA, `@<${YOU}>?`, "markdown"]] }]);
  const known = nothingKnown();
  const comments = () =>
    asked
      .splice(0)
      .filter((url) => url.includes("/comments"))
      .map((url) => /\d+(?=\/comments)/.exec(url)?.[0]);
  await read(get, known);
  expect(comments()).toEqual(["2", "1"].sort());
  await read(get, known);
  expect(comments()).toEqual(["2"]);
  quiet.changed = 1;
  await read(get, known);
  expect(comments().sort()).toEqual(["1", "2"]);
});

it("says so when Azure DevOps refuses the mentions, and still gives your own items' discussions", async () => {
  let down = false;
  const { get } = azure(
    [
      { id: 1, said: [[ANNA, "Started"]] },
      { id: 2, mentioned: true, said: [[ANNA, `@<${YOU}>?`, "markdown"]] },
    ],
    (_, wiql) => down && wiql.includes("@RecentMentions"),
  );
  const known = nothingKnown();
  await read(get, known);
  down = true;
  expect((await read(get)).items.map((d) => d.id)).toEqual([1]);
  const { items, failures, answered } = await read(get, known);
  // The ones it named last time still concern you.
  expect(items.map((d) => d.id)).toEqual([2, 1]);
  expect(answered).toBe(true);
  expect(failures).toMatchObject([{ partial: true, error: expect.stringContaining("didn't say who mentioned you") }]);
});

it("leaves out your items in a finished state of the team's own, unless they mention you", async () => {
  const { get } = azure([
    { id: 1, said: [[ANNA, "Out now"]], state: "Released" },
    { id: 2, mentioned: true, said: [[ANNA, `@<${YOU}>?`, "markdown"]], state: "Released" },
  ]);
  expect((await read(get)).items.map((d) => d.id)).toEqual([2]);
});

it.each([
  ["nobody", "Done, see https://example.com/web?path=/a"],
  ["others", "Can you look at https://example.com/spec?"],
  ["others", `Over to you (@<${ANNA}>)`],
  ["nobody", "Installed @azure/identity instead"],
] as const)("has %s waiting after you wrote: %s", async (waits, text) => {
  const { get } = azure([{ id: 1, said: [[YOU, text, "markdown"]] }]);
  expect((await read(get)).items[0]?.waits).toBe(waits);
});

it("finds a mention edited into a comment, though the item's date stays", async () => {
  const item: Item = { id: 1, said: [[ANNA, "Started"]] };
  const { get } = azure([item]);
  const known = nothingKnown();
  expect((await read(get, known)).items[0]?.waits).toBe("nobody");
  item.said = [[ANNA, `Started, @<${YOU}>`, "markdown"]];
  item.mentioned = true;
  expect((await read(get, known)).items[0]?.waits).toBe("you");
});

it("keeps the discussions of a project whose states can't be read, and says so", async () => {
  const { get } = azure([{ id: 1, said: [[ANNA, "Started"]] }], (url) => url.includes("/workitemtypes"));
  const { items, failures } = await read(get);
  expect(items.map((d) => d.id)).toEqual([1]);
  expect(failures).toMatchObject([{ partial: true, error: expect.stringContaining("states of Payments") }]);
});

it("fails an organization of which no discussion can be read", async () => {
  const { get } = azure([{ id: 1, said: [[ANNA, "Started"]] }], (url) => url.includes("/comments"));
  const { failures, answered } = await read(get);
  expect(answered).toBe(false);
  expect(failures).toMatchObject([{ partial: false }]);
});

it("fails an organization when the network goes while its discussions are read, also with some read before", async () => {
  const quiet: Item = { id: 1, said: [[ANNA, "Started"]] };
  const { get } = azure([quiet, { id: 2, said: [[ANNA, "Done"]] }]);
  const known = nothingKnown();
  await read(get, known);
  quiet.changed = 1;
  const cut = ((url: string, init?: RequestInit) =>
    url.includes("/comments")
      ? Promise.reject(
          new TypeError("fetch failed", { cause: Object.assign(new Error("no DNS"), { code: "ENOTFOUND" }) }),
        )
      : get(url, init)) as typeof fetch;
  const { failures, answered } = await read(cut, known);
  expect(answered).toBe(false);
  expect(failures).toMatchObject([{ partial: false, error: "MoonVane can't reach Azure DevOps" }]);
});

it("never tells someone else who waits for the account before", async () => {
  let who = YOU;
  let down = false;
  const { get } = azure(
    [{ id: 1, mentioned: true, said: [[ANNA, `@<${YOU}>?`, "markdown"]] }],
    (url) => down && url.includes("/comments"),
    () => who,
  );
  const known = nothingKnown();
  await read(get, known);
  who = ANNA;
  down = true;
  expect((await read(get, known)).items).toEqual([]);
});

it("names a discussion that can't be read, and keeps what was read before", async () => {
  let down = false;
  const item: Item = { id: 1, said: [[ANNA, "Started"]] };
  const { get } = azure([item, { id: 2, said: [[ANNA, "Done?"]] }], (url) => down && url.includes("/1/comments"));
  const known = nothingKnown();
  await read(get, known);
  down = true;
  item.changed = 1;
  const { items, failures } = await read(get, known);
  expect(items.map((d) => d.id)).toEqual([2, 1]);
  expect(failures).toMatchObject([{ partial: true, error: expect.stringContaining("#1") }]);
});

it("names an organization that failed, and still gives the others' discussions", async () => {
  const { get } = azure([{ id: 1, said: [[ANNA, "Started"]] }]);
  const { items, failures, answered } = await read(get, nothingKnown(), ["down", "shop"]);
  expect([items.length, answered]).toEqual([1, true]);
  expect(failures).toMatchObject([{ organization: "down", partial: false }]);
});

it.each([
  ["html", "<style>p{}</style><p>Is 5 &lt; 6&nbsp;&amp; ok?</p><p>Yes<br>so&#33;</p>", "Is 5 < 6 & ok? Yes so!"],
  [
    "markdown",
    "# Plan\n- **Bold** and `code`\n![x](y) [the sheet](https://example.com)",
    "Plan Bold and code the sheet",
  ],
] as const)("puts a %s comment on one line", (format, text, line) => {
  expect(plainText({ format, text })).toBe(line);
});

it("has nobody waiting on a discussion without comments left", () => {
  const none: ItemComment[] = [];
  expect(waiting(none)).toBeNull();
});
