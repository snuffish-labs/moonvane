import { expect, it } from "vitest";
import type { Pull, Work, WorkItemRow } from "../src/protocol.js";
import { gapsIn, lastWorkday, standUpOf, standUpRequest } from "../src/stand-up.js";
import type { AnyWorkItem } from "../src/work.js";

it("goes back to 09:00 on the last working day", () => {
  const from = (day: number) => lastWorkday(new Date(2026, 11, day, 8, 30));
  const friday = new Date(2026, 11, 18, 9);
  // Saturday, Sunday and Monday go back to Friday; Tuesday to Monday.
  for (const day of [19, 20, 21]) expect(from(day)).toEqual(friday);
  expect(from(22)).toEqual(new Date(2026, 11, 21, 9));
});

const item = (id: number, over: Partial<AnyWorkItem> = {}): AnyWorkItem => ({
  organization: "shop",
  project: "Payments",
  id,
  type: "Task",
  title: `Item ${id}`,
  state: "Doing",
  category: "inProgress",
  sprint: "Payments",
  changed: "2026-12-21T10:00:00Z",
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
  ...over,
});

it("tells Claude what changed, what is open besides, your pull requests and your sessions", () => {
  const since = new Date("2026-12-18T08:00:00Z");
  const pull = {
    id: 1493,
    title: "Charge again",
    created: "2026-12-21T10:00:00Z",
    draft: false,
    conflicts: true,
    checks: { build: "failed", policies: { passed: 0, required: 0 }, list: [] },
  } as unknown as Pull;
  const { prompt } = standUpRequest("/empty", {
    since,
    changed: [item(1, { state: "Closed", category: "finished" }), item(2)],
    open: [item(2) as WorkItemRow, item(3) as WorkItemRow],
    pulls: [pull],
    sessions: [{ title: "Stop retries", folder: "shop-api" }],
  });
  const [, changed = "", open = ""] = prompt.split(/My (?:other open )?work items/);
  expect(changed).toContain('Task #1 "Item 1": Closed (finished)');
  expect(open).toContain("#3");
  // Not named twice.
  expect(open).not.toContain("#2 ");
  expect(prompt).toContain('!1493 "Charge again": opened since then, has conflicts, its build failed');
  expect(prompt).toContain('"Stop retries" in shop-api');
});

it("takes a stand-up only with its three parts", () => {
  expect(standUpOf({ did: " A. ", next: "B.", inTheWay: "Nothing." })).toEqual({
    did: "A.",
    next: "B.",
    inTheWay: "Nothing.",
  });
  expect(() => standUpOf({ did: "A." })).toThrow("three parts");
});

it("says what it lacks: items, and pull requests that aren't read, or not since long", () => {
  const down = { organization: "club", error: "Down.", partial: false };
  const some = { organization: "shop", error: "No state.", partial: true };
  const work = { state: "synced", at: "", items: [], failures: [down, some] } as unknown as Work;
  const inbox = { state: "synced" as const, at: "", pulls: [], failures: [], error: null };
  expect(gapsIn([down], work, inbox)).toEqual([
    "The items of club are left out: Down.",
    "Some items of shop are left out: No state.",
  ]);
  expect(gapsIn([], { state: "syncing" }, { state: "syncing" })).toEqual([
    "Your open work items are left out: they aren't read yet.",
    "Your pull requests are left out: they aren't read yet.",
  ]);
  const failed = { state: "failed", error: "Down." } as Work;
  expect(gapsIn([], failed, { state: "failed", error: "No right." })).toEqual([
    "Your open work items are left out: Down.",
    "Your pull requests are left out: No right.",
  ]);
  expect(gapsIn([], { ...work, failures: [] } as Work, { ...inbox, error: "Offline." })).toEqual([
    "Your pull requests are from an earlier read: Offline.",
  ]);
});
