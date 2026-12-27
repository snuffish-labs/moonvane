import type { Work, WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { GitHubState, IssueRow } from "@moonvane/github/protocol";
import { expect, it } from "vitest";
import { bothWork, placesOf } from "../../../src/renderer/devops/host.js";

const NONE = { error: null, signInRefused: false, offline: false, next: null } as const;
const item = (id: number, changed: string): WorkItemRow => ({
  ...{ organization: "shop", project: "Payments", id, type: "Task", title: `Item ${id}`, state: "New" },
  ...{ category: "proposed", sprint: "Payments", changed, url: "https://x" },
});
const issue = (id: number, changed: string, name = "atlas"): IssueRow => ({
  ...item(id, changed),
  ...{ organization: `example-labs/${name}`, project: name, repositoryId: "501", sprint: name },
});
const azure = (...items: WorkItemRow[]): Work => ({ state: "synced", at: "10:00", items, failures: [], ...NONE });
const read = (issues: IssueRow[], missingIssues: string[] = []) => ({
  ...{ account: { id: 7, login: "me", name: "Sam" }, at: "09:00", pulls: {}, open: [], missing: [] },
  ...{ issues, missingIssues },
});
const on = (issues: IssueRow[] | null, extra: object = {}): GitHubState => ({
  ...{ state: "on", read: issues && read(issues), error: null },
  ...extra,
});
const numbers = (work: Work) => work.state === "synced" && work.items.map((i) => i.id);
const OUT: Work = { state: "signed-out" };

it("is Azure DevOps' own list, as it was, without GitHub", () => {
  const work = azure(item(1, "a"));
  expect(bothWork(work, { state: "off" })).toBe(work);
});

it("has both places' items in one list, the ones changed last first", () => {
  const both = bothWork(azure(item(3, "2026-12-03"), item(1, "2026-12-01")), on([issue(2, "2026-12-02")]));
  expect(numbers(both)).toEqual([3, 2, 1]);
  expect(both).toMatchObject({ gitHub: "too", at: "10:00", gitHubAt: "09:00" });
});

it("shows GitHub's alone while Azure DevOps has no sign-in", () => {
  expect(bothWork(OUT, on([issue(2, "a")]))).toMatchObject({ state: "synced", gitHub: "alone", azure: OUT });
  expect(bothWork(OUT, on(null))).toMatchObject({ state: "syncing" });
  expect(bothWork(OUT, on(null, { error: "No gh" }))).toMatchObject({ state: "failed", error: "No gh" });
});

it("shows what the last launch kept until GitHub is read", () => {
  const kept = { at: "08:00", issues: [issue(2, "a")] };
  expect(numbers(bothWork(OUT, on(null, { kept })))).toEqual([2]);
});

it("shows the place that answered, and says what the other is up to", () => {
  expect(bothWork(azure(), on(null))).toMatchObject({ reading: "GitHub" });
  expect(bothWork({ state: "syncing" }, on([]))).toMatchObject({ state: "synced", reading: "Azure DevOps" });
  const failed = bothWork({ state: "failed", ...NONE, error: "Azure DevOps answered 500" }, on([]));
  expect(failed).toMatchObject({ failures: [{ organization: "Azure DevOps", error: "Azure DevOps answered 500" }] });
});

it("says why GitHub's issues are old, and what GitHub left out", () => {
  const both = bothWork(azure(), { state: "on", read: read([], ["No access to harbor"]), error: "Timed out" });
  expect(both).toMatchObject({
    failures: [
      { organization: "GitHub", error: "Timed out", partial: false },
      { organization: "GitHub", error: "No access to harbor", partial: true },
    ],
  });
});

it("counts the items in each place, the fullest first, and two of one name apart", () => {
  const items = [issue(1, "a"), issue(2, "a", "tidy"), issue(3, "a", "tidy"), { ...item(4, "a"), project: "atlas" }];
  expect(placesOf(items).map((p) => [p.id, p.name, p.count])).toEqual([
    ["example-labs/tidy", "tidy", 2],
    ["example-labs/atlas", "atlas", 1],
    ["shop/atlas", "atlas", 1],
  ]);
});
