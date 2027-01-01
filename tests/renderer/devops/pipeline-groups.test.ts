import type { PipelineRun } from "@moonvane/pulls/protocol";
import { expect, it } from "vitest";
import { bothRuns } from "../../../src/renderer/devops/host.js";
import { branchOf, groupRuns, lasted, partOld, runsHeadline } from "../../../src/renderer/devops/pipelines/groups.js";
import { pipelineRuns } from "../../../src/renderer/example/pipelines-data.js";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const both = pipelineRuns(NOW);
const all = bothRuns(both);
const items = all.state === "synced" ? all.items : [];
const some = (id: number, more: Partial<PipelineRun>): PipelineRun => {
  const [run] = items.filter((r) => r.id === 811);
  if (!run) throw new Error("No run to start from");
  const queued = new Date(NOW - 60_000 * (1000 - id)).toISOString();
  return {
    ...run,
    branch: "main",
    pull: null,
    onDefault: true,
    id,
    queued,
    started: queued,
    finished: queued,
    ...more,
  };
};
const ids = (runs: readonly PipelineRun[]) => runs.map((r) => r.id);

it("puts what goes on first, what waits after it, and a main branch's failure before the others", () => {
  const { going, failed, passed } = groupRuns(items);
  expect(ids(going)).toEqual([812, 3131, 96]);
  expect(ids(failed)).toEqual([3127, 809]);
  expect(ids(passed)).toEqual([811, 3125, 41, 3098, 40]);
});

it("parts what passed over 30 days ago from the rest, by when it ended", () => {
  const ago = (days: number) => new Date(NOW - days * 24 * 60 * 60_000).toISOString();
  const runs = [
    some(1, { finished: ago(30) }),
    some(2, { finished: ago(30.1) }),
    // One that Azure DevOps gives no end for goes by when it was asked for.
    some(3, { queued: ago(40), finished: null }),
    some(4, { queued: ago(31), finished: ago(1) }),
  ];
  const { recent, old } = partOld(runs, NOW);
  expect([ids(recent), ids(old)]).toEqual([
    [1, 4],
    [2, 3],
  ]);
});

it("shows how a pipeline went last on each branch, whatever was cancelled or skipped since", () => {
  const { failed, passed } = groupRuns([
    some(1, { state: "failed" }),
    some(2, { state: "passed" }),
    some(3, { state: "failed", branch: "fix", onDefault: false }),
    some(4, { state: "cancelled", branch: "fix", onDefault: false }),
    // A fork's main isn't the repository's.
    some(5, { state: "failed", onDefault: false, fork: "900" }),
    some(6, { state: "skipped" }),
    some(7, { state: "failed", pipelineId: 99 }),
  ]);
  expect([ids(failed), ids(passed)]).toEqual([[7, 5, 3], [2]]);
});

it("counts a merge queue as one branch, though each try has its own", () => {
  const queue = (n: number) => ({ branch: `gh-readonly-queue/main/pr-${n}-abc`, onDefault: false });
  const runs = [some(1, { state: "failed", ...queue(12) }), some(2, { state: "passed", ...queue(13) })];
  const { failed, passed } = groupRuns(runs);
  expect([ids(failed), ids(passed)]).toEqual([[], [2]]);
  expect(passed.map(branchOf)).toEqual(["merge queue"]);
});

it("names main for a push to it, though a pull request goes from there", () => {
  expect([branchOf(some(1, { pull: 45 })), branchOf(some(2, { pull: 45, branch: "fix", onDefault: false }))]).toEqual([
    "main",
    "#45",
  ]);
});

it("says whether a main branch fails, and what goes on now", () => {
  const says = (...runs: PipelineRun[]) => {
    const { lead, rest } = runsHeadline(groupRuns(runs));
    return `${lead} ${rest}`;
  };
  expect(says(...items)).toBe("main is failing in shop-web. 2 runs go on now and 1 waits to start.");
  expect(says(some(1, {}))).toBe("Everything passed last. Nothing runs now.");
  expect(says(some(1, { state: "failed", branch: "fix", onDefault: false }), some(2, { state: "running" }))).toBe(
    "No main branch is failing. 1 run goes on now.",
  );
  const bad = (id: number, repository: string, branch = "main") =>
    some(id, { state: "failed", repository, repositoryId: repository, branch });
  expect(says(bad(1, "a"), bad(2, "b"), bad(3, "c", "trunk"))).toBe(
    "The main branch is failing in c, b and a. Nothing runs now.",
  );
  expect(says(...["a", "b", "c", "d"].map((r, i) => bad(i, r)))).toMatch(/^main is failing in 4 repositories\./);
});

it("writes how long something took", () => {
  const took = (s: number) =>
    lasted("2026-12-20T09:00:00Z", new Date(Date.parse("2026-12-20T09:00:00Z") + s * 1000).toISOString());
  expect([0, 41, 60, 246, 3600, 4830].map(took)).toEqual(["0s", "41s", "1m", "4m 6s", "1h", "1h 20m"]);
  expect(lasted(null, null)).toBe("");
});

it("says what GitHub couldn't give beside Azure DevOps' own trouble", () => {
  if (both.gitHub.state !== "synced") throw new Error("Not read");
  const wait = "GitHub asks MoonVane to wait";
  const later = { ...both.gitHub, error: wait, signInRefused: false, offline: false, next: null } as const;
  const read = bothRuns({ azure: both.azure, gitHub: later });
  expect(read).toMatchObject({ error: null, failures: [{ organization: "GitHub", error: wait, partial: false }] });
  expect(bothRuns({ azure: { state: "signed-out" }, gitHub: later })).toMatchObject({ error: wait });
});
