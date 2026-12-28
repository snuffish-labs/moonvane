import type {
  Builds,
  Discussion,
  Discussions,
  ExplainedBuild,
  Work,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import type { GitHubState, IssueRow } from "@moonvane/github/protocol";
import { describe, expect, it } from "vitest";
import { bothBuilds, bothDiscussions, bothWork, placesOf } from "../../../src/renderer/devops/host.js";
import { onGitHub } from "../../../src/shared/place.js";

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
  ...{ discussions: [], missingDiscussions: [], builds: [], missingBuilds: [] },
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

it("keeps what you can do about Azure DevOps' sign-in and the network while GitHub's list shows", () => {
  const refused = { error: "Azure DevOps refused the sign-in", signInRefused: true, offline: false, next: null };
  const offline = { error: "No network", signInRefused: false, offline: true, next: null };
  for (const trouble of [refused, offline])
    expect(bothWork({ state: "failed", ...trouble }, on([]))).toMatchObject({
      state: "synced",
      failures: [],
      ...trouble,
    });
  const threads = bothDiscussions({ state: "failed", ...refused }, on([]));
  expect(threads).toMatchObject({ state: "synced", failures: [], ...refused });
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
  expect(placesOf(items, null).map((p) => [p.id, p.name, p.count])).toEqual([
    ["github.com/example-labs/tidy", "tidy", 2],
    ["github.com/example-labs/atlas", "atlas", 1],
    ["dev.azure.com/shop/atlas", "atlas", 1],
  ]);
  // The one that shows alone keeps its chip with nothing in it.
  expect(placesOf(items, onGitHub("example-labs", "docs")).at(-1)).toMatchObject({ name: "docs", count: 0 });
});

describe("what waits for you in both places", () => {
  const said = (id: number, created: string, extra: Partial<Discussion> = {}) =>
    ({ organization: "example-labs/atlas", id, comment: { id, created }, ...extra }) as Discussion;
  const failed = (id: number, finished: string) => ({ id, finished }) as ExplainedBuild;
  const synced = { state: "synced" as const, at: "10:00", failures: [], ...NONE };
  const having = (discussions: Discussion[], builds: ExplainedBuild[], missingBuilds: string[] = []): GitHubState => ({
    ...{ state: "on", error: null },
    read: { ...read([]), discussions, builds, missingBuilds },
  });
  const ids = (some: Discussions | Builds) => some.state === "synced" && some.items.map((i) => i.id);

  it("is one list, the newest first, without the discussions on pull requests", () => {
    const gitHub = having([said(4, "2026-12-04", { pull: true }), said(2, "2026-12-02")], [failed(6, "2026-12-06")]);
    const azure: Discussions = { ...synced, items: [said(3, "2026-12-03"), said(1, "2026-12-01")] };
    expect(ids(bothDiscussions(azure, gitHub))).toEqual([3, 2, 1]);
    expect(ids(bothDiscussions({ state: "signed-out" }, gitHub))).toEqual([2]);
    expect(ids(bothBuilds({ ...synced, items: [failed(5, "2026-12-05")] }, gitHub))).toEqual([6, 5]);
    expect(bothBuilds({ state: "syncing" }, { state: "off" })).toEqual({ state: "syncing" });
  });

  it("says what is missing from the place that couldn't be read", () => {
    const failure: Builds = { state: "failed", ...NONE, error: "Azure DevOps answered 500" };
    expect(bothBuilds(failure, having([], [], ["Runs in a/b couldn't be read"]))).toMatchObject({
      state: "synced",
      failures: [
        { organization: "GitHub", error: "Runs in a/b couldn't be read" },
        { organization: "Azure DevOps", error: "Azure DevOps answered 500" },
      ],
    });
    expect(bothBuilds(failure, { state: "on", read: null, error: null })).toBe(failure);
    expect(bothBuilds({ state: "signed-out" }, { state: "on", read: null, error: "No gh" })).toMatchObject({
      ...{ state: "failed", error: "No gh" },
    });
  });
});
