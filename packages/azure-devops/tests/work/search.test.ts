import { expect, it } from "vitest";
import type { WorkSearch } from "../../src/protocol.js";
import type { KnownToItems } from "../../src/work/item.js";
import { findWork, moreOf, moreWork, searchOf } from "../../src/work/search.js";

type Item = { id: number; type?: string; title?: string; state?: string; parent?: number; who?: string };

const TEAM = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Checkout" };
const nothingKnown = (): KnownToItems => ({ states: new Map(), you: new Map() });

/** Azure DevOps with `items` in shop's project Payments, giving their numbers for every query. */
function azure(items: Item[], bugStates: Record<string, string> = { New: "Proposed", Closed: "Completed" }) {
  const queries: string[] = [];
  const batches: number[][] = [];
  const get = (async (url: string, init: RequestInit) => {
    init.signal?.throwIfAborted();
    if (url.includes("/workitemtypes?")) {
      const states = (all: Record<string, string>) =>
        Object.entries(all).map(([name, category]) => ({ name, category }));
      return Response.json({
        value: [
          { name: "Bug", states: states(bugStates) },
          { name: "Dev's task", states: states({ Closed: "InProgress", Shipped: "Completed" }) },
        ],
      });
    }
    if (url.includes("/connectionData")) return Response.json({ authenticatedUser: { id: "me" } });
    const body = JSON.parse(String(init.body)) as { query: string; ids: number[] };
    if (url.includes("/wiql?")) {
      expect(url).toContain("https://dev.azure.com/shop/p1/_apis/wit/wiql?$top=19999&");
      queries.push(body.query);
      return Response.json({ workItems: items.map(({ id }) => ({ id })) });
    }
    batches.push(body.ids);
    return Response.json({
      value: body.ids.map((id) => {
        const item = items.find((i) => i.id === id);
        return {
          id,
          fields: {
            "System.TeamProject": "Billing",
            "System.WorkItemType": item?.type ?? "Bug",
            "System.Title": item?.title ?? `Item ${id}`,
            "System.State": item?.state ?? "New",
            "System.IterationPath": "Payments\\Sprint 51",
            "System.CreatedDate": "2026-01-12T08:00:00Z",
            "System.ChangedDate": "2026-01-20T08:00:00Z",
            ...(item?.parent ? { "System.Parent": item.parent } : {}),
            ...(item?.who ? { "System.AssignedTo": { id: item.who, displayName: `Name ${item.who}` } } : {}),
          },
        };
      }),
    });
  }) as unknown as typeof fetch;
  const known = nothingKnown();
  const find = (words: string, signal = new AbortController().signal, view: Partial<WorkSearch> = {}) =>
    findWork(TEAM, { words, order: "created", done: false, ...view }, "Basic x", get, known, signal);
  return { find, get, queries, batches };
}

it("lists what is open, whatever the types call their finished states, newest first", async () => {
  const { find, queries } = azure([{ id: 2 }, { id: 1 }]);
  const found = await find("");
  expect(found).toMatchObject({ team: TEAM, total: 2, rest: [] });
  expect(found.items.map((i) => i.id)).toEqual([2, 1]);
  // Closed is finished for a bug, and under way for the team's own type, whose name needs its quote doubled.
  expect(queries[0]).toContain("([System.WorkItemType] <> 'Bug' OR [System.State] <> 'Closed')");
  expect(queries[0]).toContain("([System.WorkItemType] <> 'Dev''s task' OR [System.State] <> 'Shipped')");
  expect(queries[0]).not.toContain("'Dev''s task' OR [System.State] <> 'Closed'");
  expect(queries[0]).toMatch(/ORDER BY \[System\.CreatedDate\] DESC$/);
});

it("leaves out a finished state the team added since the last search", async () => {
  const bugStates: Record<string, string> = { New: "Proposed", Closed: "Completed" };
  const { find, queries } = azure([{ id: 1 }, { id: 2, state: "Verified" }], bugStates);
  await find("item 1");
  bugStates.Verified = "Completed";
  await find("");
  expect(queries.at(-2)).toContain("([System.WorkItemType] <> 'Bug' OR [System.State] <> 'Verified')");
});

it("goes by the project's id, and names it as it is called now", async () => {
  const { find } = azure([{ id: 1 }]);
  // The team was followed when the project was called Payments.
  expect((await find("")).items[0]).toMatchObject({
    project: "Billing",
    url: "https://dev.azure.com/shop/Billing/_workitems/edit/1",
  });
});

it("counts the open ones that are more than a year old", async () => {
  const { find, queries } = azure([{ id: 2 }, { id: 1 }]);
  expect((await find("")).old).toBe(2);
  expect(queries[1]).toContain("[System.State] <> 'Closed') AND");
  expect(queries[1]).toContain("AND [System.CreatedDate] < @Today - 365 ORDER BY");
  expect((await find("item")).old).toBeNull();
});

it("finds each word in the title, done items too, and a quote stays text", async () => {
  const { find, queries } = azure([{ id: 1, state: "Closed" }]);
  const found = await find("  customer's' OR 1=1 ");
  expect(found.items[0]).toMatchObject({ state: "Closed", category: "finished" });
  expect(queries).toEqual([
    "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project" +
      " AND [System.Title] CONTAINS 'customer''s''' AND [System.Title] CONTAINS 'OR' AND [System.Title] CONTAINS '1=1'" +
      " ORDER BY [System.CreatedDate] DESC",
  ]);
});

it("finds a number, with or without #, as an item's own and in titles", async () => {
  const { find, queries } = azure([{ id: 9012 }]);
  await find("#9012");
  await find("9012");
  await find("99999999999");
  expect(queries[0]).toContain("([System.Id] = 9012 OR [System.Title] CONTAINS '9012')");
  expect(queries[1]).toBe(queries[0]);
  // No item has a number that large, and Azure DevOps refuses the query.
  expect(queries[2]).not.toContain("[System.Id] =");
});

it("reads 200 at a time, and the next ones when asked", async () => {
  const { find, get, batches } = azure(Array.from({ length: 450 }, (_, i) => ({ id: i + 1 })));
  const found = await find("");
  expect(found.total).toBe(450);
  expect(found.items).toHaveLength(200);
  expect(found.rest).toHaveLength(250);
  const next = await moreWork(TEAM, found.rest.slice(0, 200), "Basic x", get, nothingKnown());
  expect(next.map((i) => i.id)).toEqual(found.rest.slice(0, 200));
  expect(batches.map((b) => b.length)).toEqual([200, 200]);
});

it("names what each is part of and who has it", async () => {
  const { find } = azure([
    { id: 9012, parent: 8801, who: "ana" },
    { id: 9011, who: "me" },
    { id: 8801, title: "Fewer lost orders" },
  ]);
  const { items } = await find("");
  expect(items[0]).toMatchObject({
    parent: { id: 8801, title: "Fewer lost orders" },
    assigned: { name: "Name ana" },
  });
  expect(items[0]?.assigned?.you).toBeUndefined();
  expect(items[1]?.assigned).toMatchObject({ you: true });
  expect(items[2]).toMatchObject({ parent: null, assigned: null });
});

it("stops when you type on", async () => {
  const { find } = azure([{ id: 1 }]);
  const typing = new AbortController();
  const found = find("ref", typing.signal);
  typing.abort();
  await expect(found).rejects.toMatchObject({ name: "AbortError" });
});

it("takes only a project and up to 200 numbers from the window", () => {
  const ask = { organization: "shop", projectId: "p1", ids: [1, 2] };
  expect(moreOf(ask)).toEqual(ask);
  expect(() => moreOf({ ...ask, ids: ["1"] })).toThrow("at most 200 numbers");
  expect(() => moreOf({ ...ask, ids: Array.from({ length: 201 }, (_, i) => i) })).toThrow("at most 200 numbers");
});

it("lists done ones too when asked, and what moved last first", async () => {
  const { find, queries } = azure([{ id: 1, state: "Closed" }]);
  const { signal } = new AbortController();
  expect(await find("", signal, { done: true, order: "changed" })).toMatchObject({ total: 1, old: 1 });
  expect(queries[0]).toBe(
    "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project ORDER BY [System.ChangedDate] DESC",
  );
});

it("takes only a search it knows from the window", () => {
  const search = { words: "refund", order: "changed", done: false };
  expect(searchOf({ ...search, more: 1 })).toEqual(search);
  for (const bad of [null, { ...search, words: 1 }, { ...search, order: "id" }, { ...search, done: "yes" }])
    expect(() => searchOf(bad)).toThrow("A search has its words");
});
