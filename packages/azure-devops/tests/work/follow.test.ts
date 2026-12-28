import { describe, expect, it } from "vitest";
import { DevOpsRefused } from "../../src/api/get.js";
import { itemsOf, whenMerged, whenOpened } from "../../src/work/follow.js";
import type { NearItem, WorkItemDetails } from "../../src/work/item.js";
import type { StateChoice } from "../../src/work/moves.js";
import { postLink } from "../../src/work/write.js";

const PULL = { organization: "shop", projectId: "p1", repositoryId: "r1", id: 1493, url: "https://x/1493" };
const near = (id: number, over: Partial<NearItem> = {}): NearItem => ({
  ...{ organization: "shop", id, type: "Task", title: `Item ${id}`, state: "Doing", category: "inProgress" },
  assigned: { name: "Sam", you: true },
  ...over,
});

function details(id: number, over: Partial<WorkItemDetails> = {}): WorkItemDetails {
  return {
    ...near(id),
    ...{ project: "Payments", rev: 4, sprint: "Payments", createdBy: { name: "Anna" } },
    ...{ description: null, criteria: null, steps: null, severity: null, foundIn: null, remaining: null },
    related: { parent: null, children: [] },
    ...{ comments: [], branches: [], pulls: [], morePulls: 0, attachments: [], failed: null, url: `https://x/${id}` },
    ...over,
  };
}

const STATES: StateChoice[] = [
  { name: "Doing", category: "inProgress" },
  { name: "In review", category: "inProgress" },
  { name: "Resolved", category: "resolved" },
  { name: "Done", category: "finished" },
  { name: "Removed", category: "finished", removes: true },
];
const story = near(9012, { type: "Story", state: "Active" });
const task = details(9106, { related: { parent: { ...story, criteria: null }, children: [] } });
const linked = { id: 1493, repositoryId: "r1" } as WorkItemDetails["pulls"][number];

const read = (items: WorkItemDetails[], states = STATES) => ({
  item: async ({ id }: { id: number }) => {
    const item = items.find((i) => i.id === id);
    if (!item) throw new DevOpsRefused(`#${id} isn't there`, 404);
    return item;
  },
  states: async () => states,
});
const rows = ({ changes }: { changes: { kind: string; item: { id: number } }[] }) =>
  changes.map((c) => `${c.kind} ${c.item.id}`);

describe("when a session's pull request opens", () => {
  it("links it to the item that the task is part of, and moves the task to review", async () => {
    const follow = await whenOpened(task, PULL, read([task, details(9012, story)]));
    expect(rows(follow)).toEqual(["link 9012", "move 9106"]);
    expect(follow.changes[1]).toMatchObject({ move: { rev: 4, from: "Doing", to: "In review" }, hours: null });
  });

  it("doesn't link it twice, and moves nothing where the team has no review or the work is over", async () => {
    const has = details(9012, { ...story, pulls: [linked] });
    expect(rows(await whenOpened(task, PULL, read([task, has])))).toEqual(["move 9106"]);
    const none = STATES.filter((s) => s.name !== "In review");
    expect((await whenOpened(task, PULL, read([task, has], none))).changes).toEqual([]);
    const over = { ...task, state: "Done", category: "finished" as const };
    expect((await whenOpened(over, PULL, read([over, has]))).changes).toEqual([]);
  });

  it("leaves an item that is in one of the team's reviews where it is", async () => {
    const waiting = details(9120, { type: "Bug", state: "In review", pulls: [linked] });
    const two = [{ name: "Ready for review", category: "inProgress" as const }, ...STATES];
    expect((await whenOpened(waiting, PULL, read([waiting], two))).changes).toEqual([]);
  });

  it("links it to another repository's pull request with the same number", async () => {
    const other = details(9012, { ...story, pulls: [{ ...linked, repositoryId: "r2" } as typeof linked] });
    expect(rows(await whenOpened(other, PULL, read([other])))).toEqual(["link 9012", "move 9012"]);
  });
});

describe("when it is merged", () => {
  const merged = (ids: number[] = [], link = false) => ({ pull: PULL, link, linked: ids });
  const jonas = details(9111, { state: "In review", assigned: { name: "Jonas" } });

  it("finishes its tasks, whoever has them, and says what stays", async () => {
    const mine = { ...task, state: "In review", remaining: 2 };
    const done = details(9112, { state: "Done", category: "finished" });
    const items = [mine, jonas, done, details(9012, story)];
    const follow = await whenMerged(task, merged([9012, 9106, 9111, 9112]), read(items));
    expect(rows(follow)).toEqual(["move 9106", "move 9111"]);
    expect(follow.changes).toMatchObject([
      { item: { of: null }, move: { to: "Done" }, hours: { left: 2 } },
      { item: { of: "Jonas" }, move: { to: "Done" }, hours: null },
    ]);
    expect(follow.stays).toEqual({ id: 9012, state: "Active" });
  });

  it("resolves a bug where the team tests it after, and leaves a story whose tasks are its work", async () => {
    const bug = details(9120, { type: "Bug" });
    expect((await whenMerged(bug, merged(), read([bug]))).changes).toMatchObject([{ move: { to: "Resolved" } }]);
    const whole = details(9012, { ...story, related: { parent: null, children: [jonas] } });
    expect((await whenMerged(whole, merged(), read([whole]))).changes).toEqual([]);
  });

  it("finishes a task whose review counts as resolved, but never by removing it", async () => {
    const reviewed = { ...task, state: "In review", category: "resolved" as const };
    expect((await whenMerged(task, merged(), read([reviewed]))).changes).toMatchObject([{ move: { to: "Done" } }]);
    const none = STATES.filter((s) => s.name !== "Done");
    expect((await whenMerged(task, merged(), read([task], none))).changes).toEqual([]);
  });

  it("also links it when you weren't asked before", async () => {
    const follow = await whenMerged(task, merged([], true), read([task, details(9012, story)]));
    expect(rows(follow)).toEqual(["link 9012", "move 9106"]);
  });

  it("leaves out a linked item you may not see, and tells nothing while its own can't be read whole", async () => {
    expect(rows(await whenMerged(task, merged([7000]), read([task])))).toEqual(["move 9106"]);
    const half = { ...task, related: { error: "answered 503" } };
    await expect(whenMerged(half, merged(), read([half]))).rejects.toThrow("503");
    await expect(whenOpened(half, PULL, read([half]))).rejects.toThrow("503");
  });

  it("asks Azure DevOps which items it links", async () => {
    const asked: string[] = [];
    const get = (async (url: string) => {
      asked.push(url);
      return Response.json({ value: [{ id: "9012" }, { id: "9106" }] });
    }) as unknown as typeof fetch;
    expect(await itemsOf(PULL, "Basic x", get)).toEqual([9012, 9106]);
    expect(asked).toEqual([
      "https://dev.azure.com/shop/_apis/git/repositories/r1/pullRequests/1493/workitems?api-version=7.1",
    ]);
  });
});

describe("linking a pull request", () => {
  const ITEM = { organization: "shop", project: "Payments", id: 9012 };
  const URL = "vstfs:///Git/PullRequestId/p1%2Fr1%2F1493";

  /** An item in Azure DevOps, whose answer to a new link is `answer`. */
  function azure(answer: (add: () => void) => Response) {
    const relations: { url: string }[] = [];
    const sent: unknown[] = [];
    const get = (async (_: string, init?: RequestInit) => {
      if (init?.method !== "PATCH") return Response.json({ relations, comments: [] });
      sent.push(JSON.parse(String(init.body)));
      return answer(() => relations.push({ url: URL }));
    }) as typeof fetch;
    return { sent, link: () => postLink(ITEM, PULL, "Basic x", get) };
  }

  it("sends the link and nothing else", async () => {
    const { sent, link } = azure(() => Response.json({}));
    expect(await link()).toEqual({ state: "sent" });
    const value = { rel: "ArtifactLink", url: URL, attributes: { name: "Pull Request" } };
    expect(sent).toEqual([[{ op: "add", path: "/relations/-", value }]]);
  });

  it("counts as sent when the item has it, though the answer was a no or none came", async () => {
    const there = azure((add) => {
      add();
      return Response.json({ message: "Relation already exists." }, { status: 400 });
    });
    expect(await there.link()).toEqual({ state: "sent" });
    const lost = azure((add) => {
      add();
      throw new TypeError("fetch failed");
    });
    expect(await lost.link()).toEqual({ state: "sent" });
  });

  it("says why it wasn't linked, or that it isn't sure", async () => {
    expect(await azure(() => new Response("", { status: 403 })).link()).toMatchObject({
      state: "refused",
      mayNot: "item",
    });
    expect(await azure(() => new Response("", { status: 502 })).link()).toMatchObject({ state: "unsure" });
  });
});
