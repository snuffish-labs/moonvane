import type { FoundItem, FoundWork } from "@moonvane/azure-devops/protocol";
import type { FoundIssue, FoundIssues } from "@moonvane/github/protocol";
import { expect, it } from "vitest";
import { bothFound, nextOf } from "../../../src/renderer/devops/search/both.js";

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T09:00:00Z`;
const found = (at: number): FoundItem & FoundIssue => ({
  ...{ organization: "shop", project: "Payments", id: at, type: "Task", title: `Item ${at}`, state: "New" },
  ...{ category: "proposed", assigned: null, sprint: "Payments", created: day(at), changed: day(at), parent: null },
  url: "https://x",
});
const team = { organization: "shop", projectId: "p", project: "Payments", id: "t", name: "Payments" };
const work = (days: number[], rest: number[] = []): FoundWork => ({
  ...{ team, total: days.length + rest.length, old: 1, items: days.map(found), rest },
});
const issues = (days: number[], more = 0): FoundIssues => ({
  ...{ total: days.length + more, old: 2, items: days.map(found), next: more > 0 ? "p2" : null, missing: [] },
});
const ids = (pages: Parameters<typeof bothFound>[0]) => bothFound(pages, "created")?.items.map((i) => i.id);

it("puts both places' items in one order", () => {
  const pages = { work: work([9, 5]), issues: issues([7, 6]) };
  expect(ids(pages)).toEqual([9, 7, 6, 5]);
  expect(bothFound(pages, "created")).toMatchObject({ total: 4, old: 3, rest: { length: 0 } });
});

it("holds back what might have an unread one over it, and reads on where the list was read least far", () => {
  // Azure DevOps was read down to 8, so its next could stand over GitHub's 7.
  const pages = { work: work([9, 8], [1, 2, 3]), issues: issues([7, 2], 5) };
  expect(ids(pages)).toEqual([9, 8]);
  expect(bothFound(pages, "created")?.rest.length).toBe(10);
  expect(nextOf(pages, "created")).toBe("work");
  expect(nextOf({ work: work([4], [1]), issues: issues([9, 7], 5) }, "created")).toBe("issues");
});

it("is the one place's list when the other isn't asked", () => {
  const alone = work([9]);
  expect(bothFound({ work: alone, issues: null }, "created")).toBe(alone);
  expect(ids({ work: null, issues: issues([7]) })).toEqual([7]);
  expect(bothFound({ work: null, issues: null }, "created")).toBeNull();
});
