import { expect, it } from "vitest";
import { beforeOf, readHistory } from "../../src/work/history.js";

const KEY = { organization: "shop", id: 9012 };
const G = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const sam = { id: G(9), displayName: "Sam" };
const at = "2026-12-20T09:00:00Z";
const to = (newValue: unknown, oldValue?: unknown) => ({ newValue, ...(oldValue !== undefined && { oldValue }) });
const git = (path: string) => ({
  rel: "ArtifactLink",
  url: `vstfs:///Git/${path.replaceAll("/", "%2F").replace("%2F", "/")}`,
});
const item = (rel: string, id: number) => ({ rel, url: `https://dev.azure.com/shop/_apis/wit/workItems/${id}` });

/** Azure DevOps with these updates of the item, oldest first. */
function azure(updates: object[]) {
  const asked: [top: number, skip: number][] = [];
  const get = (async (url: string) => {
    if (url.endsWith("/connectionData")) return Response.json({ authenticatedUser: { id: G(9) } });
    const query = new URL(url).searchParams;
    const [top, skip] = [Number(query.get("$top")), Number(query.get("$skip"))];
    asked.push([top, skip]);
    return Response.json({ value: updates.slice(skip, skip + top) });
  }) as typeof fetch;
  const read = (before: number | null, rev = updates.length) =>
    readHistory(KEY, { before, rev }, "Basic x", get, { states: new Map(), you: new Map() });
  return { read, asked };
}

it("says who changed what, newest first, without what Azure DevOps keeps for itself", async () => {
  const kept = { "System.Rev": to(2, 1), "System.ChangedDate": to(at), "WEF_1_Kanban.Column": to("Doing", "New") };
  const { read } = azure([
    { id: 1, revisedBy: sam, revisedDate: at, fields: { "System.Title": to("Retry"), "System.ChangedDate": to(at) } },
    { id: 2, revisedBy: { id: G(8), displayName: "Anna L." }, revisedDate: at, fields: kept },
    {
      ...{ id: 3, revisedBy: sam, revisedDate: "9999-01-01T00:00:00Z" },
      fields: {
        ...kept,
        "System.AssignedTo": to(sam),
        "Microsoft.VSTS.Scheduling.RemainingWork": to(1, 4),
        "Microsoft.VSTS.Common.Reason": to("Done"),
        "Custom.Reason": to("Late"),
        "System.History": to("<div>Done soon</div>"),
      },
    },
    {
      ...{ id: 4, revisedBy: { id: G(8), displayName: "Anna L." }, revisedDate: "2026-12-21T09:00:00Z" },
      relations: {
        added: [
          item("System.LinkTypes.Hierarchy-Forward", 9106),
          git(`PullRequestId/${G(1)}/${G(2)}/1493`),
          git(`Ref/${G(1)}/${G(2)}/GBfeature/x`),
          { rel: "AttachedFile", url: "https://x", attributes: { name: "codes.xlsx" } },
          { rel: "ArtifactLink", url: "vstfs:///Build/Build/7", attributes: { name: "Fixed in Build" } },
        ],
        removed: [item("System.LinkTypes.Hierarchy-Reverse", 8801), item("System.LinkTypes.Related", 7)],
      },
    },
  ]);
  const { changes, before } = await read(null);
  expect(before).toBeNull();
  expect(changes).toEqual([
    {
      ...{ id: 4, at: "2026-12-21T09:00:00Z", by: { name: "Anna L.", id: G(8) }, fields: [] },
      links: [
        { kind: "task", name: "9106" },
        { kind: "pull", name: "1493" },
        { kind: "branch", name: "feature/x" },
        { kind: "file", name: "codes.xlsx" },
        { kind: "other", name: "Fixed in Build" },
        { kind: "parent", name: "8801", removed: true },
        { kind: "item", name: "7", removed: true },
      ],
    },
    {
      ...{ id: 3, at, by: { name: "Sam", id: G(9), you: true }, commented: true, links: [] },
      fields: [
        { field: "assigned to", before: null, after: "Sam" },
        { field: "remaining work", before: "4", after: "1" },
        { field: "reason", before: null, after: "Late" },
      ],
    },
    { id: 1, at, by: { name: "Sam", id: G(9), you: true }, created: true, fields: [], links: [] },
  ]);
});

it("comes a page at a time, the last ones first, with those that links from other items added", async () => {
  const updates = Array.from({ length: 450 }, (_, i) => ({
    ...{ id: i + 1, revisedBy: sam, revisedDate: at },
    fields: { "System.State": to(`s${i + 1}`, `s${i}`) },
  }));
  const { read, asked } = azure(updates);
  const last = await read(null, 410);
  expect(asked.splice(0)).toEqual([
    [200, 210],
    [200, 410],
  ]);
  expect([last.changes[0]?.id, last.changes.at(-1)?.id, last.before]).toEqual([450, 211, 210]);
  const older = await read(last.before);
  expect([older.changes[0]?.id, older.changes.at(-1)?.id, older.before]).toEqual([210, 11, 10]);
  const first = await read(older.before);
  expect([first.changes[0]?.id, first.changes.at(-1)?.id, first.before]).toEqual([10, 1, null]);
  expect(asked).toEqual([
    [200, 10],
    [10, 0],
  ]);
});

it("takes the last ones, or those before a number, from the window", () => {
  expect(beforeOf({ before: null })).toBeNull();
  expect(beforeOf({ before: 200 })).toBe(200);
  for (const bad of [null, {}, { before: 0 }, { before: "1" }]) expect(() => beforeOf(bad)).toThrow("Older changes");
});
