import { expect, it } from "vitest";
import { lastOfEach, type PipelineRun, worthAsking } from "../../src/runs/runs.js";

const run = (id: number, over: Partial<PipelineRun>): PipelineRun => ({
  ...{ organization: "harbor/web", project: "web", id, repositoryId: "501", repository: "web", pipelineId: 9 },
  ...{ pipeline: "CI", number: String(id), title: "Turn the map", branch: "patch-1", fork: null, onDefault: false },
  ...{
    pull: null,
    by: "mira-k",
    scheduled: false,
    commit: null,
    state: "passed",
    jobs: null,
    failedIn: null,
    waited: 0,
  },
  ...{ queued: `2026-12-20T09:0${id}:00Z`, started: null, finished: null, url: "https://github.com/harbor/web" },
  ...over,
});

it("keeps two forks' branches with the same name apart, so one that passes hides no failure of the other", () => {
  const runs = [run(1, { fork: "900", state: "failed" }), run(2, { fork: "901" }), run(3, { state: "failed" })];
  expect(lastOfEach(runs).map((r) => r.id)).toEqual([3, 2, 1]);
});

it("asks for the jobs of what goes on and of the failures that still stand, and of nothing else", () => {
  const runs = [
    run(1, { state: "failed" }),
    run(2, { state: "failed" }),
    run(3, { state: "failed", branch: "main" }),
    run(4, { branch: "main" }),
    run(5, { state: "running" }),
    run(6, { state: "queued" }),
  ];
  expect([...worthAsking(runs)].map((r) => r.id)).toEqual([5, 2]);
});
