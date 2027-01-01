import { expect, it } from "vitest";
import { Offline, RateLimited } from "../../src/api/ask.js";
import {
  cancelRun,
  noRunsKnown,
  parseWorkflowDispatch,
  readDefinitions,
  readJobs,
  readLog,
  readRuns,
  rerunRun,
  triggerRun,
} from "../../src/runs/runs.js";

const SHA = "a".repeat(40);
const WEB = "/repos/harbor/web";
const KEY = { organization: "harbor/web", project: "web", id: 7 };
const run = (id: number, extra: object = {}) => ({
  ...{ id, workflow_id: 9, name: "CI", run_number: id + 100, display_title: "Paste a link", event: "push" },
  ...{ head_branch: "main", head_sha: SHA, head_repository: { id: 501 }, pull_requests: [] },
  ...{ actor: { login: "mira-k" }, status: "completed", conclusion: "success" },
  created_at: `2026-12-20T09:0${id}:00Z`,
  run_started_at: `2026-12-20T09:0${id}:05Z`,
  updated_at: `2026-12-20T09:0${id}:50Z`,
  html_url: `https://github.com/harbor/web/actions/runs/${id}`,
  ...extra,
});
const step = (number: number, name: string, conclusion: string | null, from: string, to: string | null) => ({
  ...{ number, name, conclusion, status: conclusion === null ? "in_progress" : "completed" },
  ...{ started_at: from, completed_at: to },
});
const FAILED_JOB = {
  ...{ id: 61, name: "test", status: "completed", conclusion: "failure" },
  ...{ started_at: "2026-12-20T09:00:00Z", completed_at: "2026-12-20T09:04:30Z" },
  steps: [
    step(1, "Set up", "success", "2026-12-20T09:00:00Z", "2026-12-20T09:00:59Z"),
    step(2, "Run npm test", "failure", "2026-12-20T09:01:00Z", "2026-12-20T09:04:20Z"),
    step(3, "Deploy", "skipped", "2026-12-20T09:04:20Z", "2026-12-20T09:04:20Z"),
  ],
};
const GOING_JOB = {
  ...{ id: 62, name: "build", status: "in_progress", conclusion: null },
  ...{ started_at: "2026-12-20T09:00:00Z", completed_at: null },
  steps: [step(1, "Set up", "success", "2026-12-20T09:00:00Z", "2026-12-20T09:00:59Z")],
};

/** GitHub with a tag on each answer, which says 304 when asked with that tag. A changed answer gets a new one. */
function github(answers: Record<string, () => unknown>) {
  const asked: string[] = [];
  const get = (async (url: string, init: RequestInit) => {
    const path = url.replace("https://api.github.com", "");
    const answer = (answers[path] ?? answers[path.split("?")[0] ?? ""])?.();
    if (answer instanceof Response) return answer;
    if (answer === undefined) return new Response(null, { status: 404 });
    const body = JSON.stringify(answer);
    const etag = `W/"${Buffer.from(body).toString("base64").slice(-40)}${body.length}"`;
    const same = new Headers(init.headers).get("If-None-Match") === etag;
    asked.push(`${same ? "same " : ""}${path}`);
    return same ? new Response(null, { status: 304 }) : new Response(body, { headers: { etag } });
  }) as unknown as typeof fetch;
  return { asked, get };
}
const web = (runs: () => object[], onMain: () => object[] = () => []) => ({
  [WEB]: () => ({ default_branch: "main" }),
  [`${WEB}/actions/runs?per_page=50`]: () => ({ workflow_runs: runs() }),
  [`${WEB}/actions/runs?branch=main&per_page=50`]: () => ({ workflow_runs: onMain() }),
  [`${WEB}/actions/runs/7/jobs`]: () => ({ total_count: 2, jobs: [FAILED_JOB, GOING_JOB] }),
});
const reading = (get: typeof fetch, tracked: Record<string, string> = { "501": "harbor/web" }, known = noRunsKnown()) =>
  readRuns(tracked, "made-up", get, known);

it("reads everyone's runs, the last first, and main's own when the last ones don't reach it", async () => {
  const { get } = github(
    web(
      () => [run(5, { head_branch: "fix/183", pull_requests: [{ number: 184 }] }), run(3)],
      () => [run(3), run(1, { event: "schedule" })],
    ),
  );
  const { runs, missing } = await reading(get);
  expect(missing).toEqual([]);
  expect(runs.map((r) => [r.id, r.branch, r.onDefault, r.pull, r.scheduled])).toEqual([
    [5, "fix/183", false, 184, false],
    [3, "main", true, null, false],
    [1, "main", true, null, true],
  ]);
  expect(runs[1]).toEqual({
    ...{ organization: "harbor/web", project: "web", repositoryId: "501", repository: "web" },
    ...{ id: 3, pipelineId: 9, pipeline: "CI", number: "103", title: "Paste a link", branch: "main", onDefault: true },
    ...{
      pull: null,
      fork: null,
      by: "mira-k",
      scheduled: false,
      commit: SHA,
      state: "passed",
      jobs: null,
      failedIn: null,
      waited: 0,
    },
    ...{ queued: "2026-12-20T09:03:00Z", started: "2026-12-20T09:03:05Z", finished: "2026-12-20T09:03:50Z" },
    url: "https://github.com/harbor/web/actions/runs/3",
  });
});

it("follows a run from queued to running to failed, and asks again only for what changed", async () => {
  let now: object = { status: "queued", conclusion: null };
  const { asked, get } = github(web(() => [run(7, now)]));
  const known = noRunsKnown();
  const [queued] = (await reading(get, undefined, known)).runs;
  expect(queued).toMatchObject({ state: "queued", started: null, finished: null, jobs: null });
  now = { status: "in_progress", conclusion: null };
  asked.length = 0;
  const [running] = (await reading(get, undefined, known)).runs;
  expect(running).toMatchObject({ state: "running", finished: null, jobs: { done: 1, of: 2 } });
  expect(asked).toEqual([
    `same ${WEB}`,
    `${WEB}/actions/runs?per_page=50`,
    `same ${WEB}/actions/runs?branch=main&per_page=50`,
    `${WEB}/actions/runs/7/jobs?filter=latest&per_page=100&page=1`,
  ]);
  now = { status: "completed", conclusion: "failure" };
  const [failed] = (await reading(get, undefined, known)).runs;
  expect(failed).toMatchObject({ state: "failed", finished: "2026-12-20T09:07:50Z", jobs: null });
  expect(failed?.failedIn).toBe("Run npm test");
  asked.length = 0;
  await reading(get, undefined, known);
  expect(asked.filter((path) => path.includes("/jobs"))).toEqual([]);
});

it("shows the list, without where each run failed, when GitHub wants to be left alone halfway", async () => {
  const known = noRunsKnown();
  const failed = [run(1, { conclusion: "failure" }), run(2, { conclusion: "failure", head_branch: "fix" })];
  const { get } = github({
    ...web(() => failed),
    [`${WEB}/actions/runs/2/jobs`]: () => new Response(null, { status: 429, headers: { "retry-after": "60" } }),
  });
  await expect(reading(get, undefined, known)).rejects.toBeInstanceOf(RateLimited);
  expect(known.last?.runs.map((r) => [r.id, r.failedIn])).toEqual([
    [2, null],
    [1, null],
  ]);
});

it("keeps a repository's runs while it can't be read, and drops them once you stop tracking it", async () => {
  const known = noRunsKnown();
  let down = false;
  const { get } = github({
    ...web(() => [run(1)]),
    ...{ [WEB]: () => (down ? new Response(null, { status: 502 }) : { default_branch: "main" }) },
  });
  await reading(get, undefined, known);
  down = true;
  const { runs, missing } = await reading(get, undefined, known);
  expect(runs.map((r) => r.id)).toEqual([1]);
  expect(missing).toHaveLength(1);
  expect((await reading(get, {}, known)).runs).toEqual([]);
});

it("lets go of the jobs of a run that isn't among the last any more", async () => {
  let last = [run(7, { status: "in_progress", conclusion: null })];
  const { get } = github(web(() => last));
  const known = noRunsKnown();
  await reading(get, undefined, known);
  expect([...known.answers.keys()].filter((path) => path.includes("/jobs"))).toHaveLength(1);
  last = [run(8)];
  await reading(get, undefined, known);
  expect([...known.answers.keys()].filter((path) => path.includes("/jobs"))).toEqual([]);
});

it("tells how a run ended, and a fork's main from the repository's own", async () => {
  const ends = ["timed_out", "startup_failure", "cancelled", "skipped", "action_required"];
  const { get } = github(
    web(() => [...ends.map((conclusion, i) => run(i + 1, { conclusion })), run(9, { head_repository: { id: 900 } })]),
  );
  const { runs } = await reading(get);
  expect(runs.map((r) => r.state)).toEqual(["passed", "skipped", "skipped", "cancelled", "failed", "failed"]);
  expect(runs[0]).toMatchObject({ onDefault: false, fork: "900" });
});

it("names a run it can't read, and goes by a workflow's file when it has no name", async () => {
  const file = ".github/workflows/ci.yml";
  const { get } = github(web(() => [run(1, { name: null, path: file }), run(2, { head_sha: "" })]));
  const { runs, missing } = await reading(get);
  expect(runs.map((r) => [r.id, r.pipeline])).toEqual([[1, file]]);
  expect(missing).toHaveLength(1);
  expect(missing[0]).toMatch(/^A run in harbor\/web couldn't be read/);
});

it("names a repository it can't read, and still brings the others", async () => {
  const { get } = github(web(() => [run(1)]));
  const { runs, missing } = await reading(get, { "501": "harbor/web", "502": "harbor/gone" });
  expect(runs).toHaveLength(1);
  expect(missing).toEqual(["Runs in harbor/gone couldn't be read: GitHub answered 404"]);
});

it("gives up at once when GitHub refuses the sign-in, wants to be left alone or can't be reached", async () => {
  await expect(reading(github({ [WEB]: () => new Response(null, { status: 401 }) }).get)).rejects.toThrow(
    "refused the sign-in",
  );
  const { get } = github({ [WEB]: () => new Response(null, { status: 429, headers: { "retry-after": "60" } }) });
  await expect(reading(get)).rejects.toBeInstanceOf(RateLimited);
  const cause = Object.assign(new Error("no"), { code: "ENOTFOUND" });
  const none = (() => Promise.reject(new TypeError("fetch failed", { cause }))) as unknown as typeof fetch;
  await expect(reading(none)).rejects.toBeInstanceOf(Offline);
});

it("has a job's log once the job ended, and not for a part that was skipped", async () => {
  const { get } = github(web(() => []));
  const jobs = await readJobs(KEY, "made-up", get, noRunsKnown());
  expect(jobs.map((j) => [j.id, j.name, j.state, j.log])).toEqual([
    ["61", "test", "failed", true],
    ["62", "build", "running", false],
  ]);
  expect(jobs[0]?.steps.map((s) => [s.id, s.state, s.log])).toEqual([
    ["1", "passed", true],
    ["2", "failed", true],
    ["3", "skipped", false],
  ]);
  expect(jobs[1]?.steps.map((s) => [s.state, s.log])).toEqual([["passed", false]]);
});

it("reads every job of a big matrix", async () => {
  const many = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ ...FAILED_JOB, id: from + i }));
  const path = `${WEB}/actions/runs/7/jobs?filter=latest&per_page=100`;
  const { get } = github({
    [`${path}&page=1`]: () => ({ total_count: 130, jobs: many(1, 100) }),
    [`${path}&page=2`]: () => ({ total_count: 130, jobs: many(101, 30) }),
  });
  expect(await readJobs(KEY, "made-up", get, noRunsKnown())).toHaveLength(130);
});

it("offers no log of a job that was cancelled before it got a machine", async () => {
  const never = { ...FAILED_JOB, conclusion: "cancelled", steps: [] };
  const { get } = github({ [`${WEB}/actions/runs/7/jobs`]: () => ({ total_count: 1, jobs: [never] }) });
  expect(await readJobs(KEY, "made-up", get, noRunsKnown())).toMatchObject([{ state: "cancelled", log: false }]);
});

it("keeps the next step's error out of a step's log, and says nothing for one that wrote nothing", async () => {
  const steps = [
    step(1, "Set up", "success", "2026-12-20T09:00:00Z", "2026-12-20T09:00:59Z"),
    step(2, "Check", "failure", "2026-12-20T09:00:59Z", "2026-12-20T09:01:05Z"),
    step(3, "Clean up", "success", "2026-12-20T09:01:30Z", "2026-12-20T09:01:31Z"),
  ];
  const log = "2026-12-20T09:00:10.1Z Machine is ready\n2026-12-20T09:00:59.6Z ##[error]No such file";
  const { get } = github({
    [`${WEB}/actions/jobs/61`]: () => ({ ...FAILED_JOB, steps }),
    [`${WEB}/actions/jobs/61/logs`]: () => new Response(log),
  });
  const read = async (at: string) => (await readLog(KEY, "61", at, "made-up", get)).log;
  expect(await read("1")).toBe("Machine is ready");
  expect(await read("2")).toBe("##[error]No such file");
  expect(await read("3")).toBe("");
});

it("reads the log of one step, or of its whole job", async () => {
  const LOG = [
    "2026-12-20T09:00:10.1234567Z Machine is ready",
    "2026-12-20T09:01:02.1234567Z  ✗ shows VAT per line",
    "2026-12-20T09:04:20.9234567Z ##[error]Process completed with exit code 1.",
  ].join("\n");
  const { get } = github({
    [`${WEB}/actions/jobs/61`]: () => FAILED_JOB,
    [`${WEB}/actions/jobs/61/logs`]: () => new Response(LOG),
  });
  const read = (at: string | null) => readLog(KEY, "61", at, "made-up", get);
  expect((await read("2")).log).toBe(" ✗ shows VAT per line\n##[error]Process completed with exit code 1.");
  expect((await read("1")).log).toBe("Machine is ready");
  expect((await read(null)).log).toContain("Machine is ready\n ✗ shows VAT");
  await expect(read("8")).rejects.toThrow("doesn't have that step any more");
});

it("re-runs failed jobs or all jobs, cancels a run, and triggers a workflow dispatch", async () => {
  const calls: { url: string; method: string | undefined; body: string | undefined }[] = [];
  const get = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method, body: init?.body ? String(init.body) : undefined });
    return new Response(null, { status: 204 });
  }) as typeof fetch;

  await rerunRun(KEY, true, "tok", get);
  await rerunRun(KEY, false, "tok", get);
  await cancelRun(KEY, "tok", get);
  await triggerRun(
    { organization: "harbor/web", project: "web", pipelineId: 9, branch: "main", inputs: { env: "staging" } },
    "tok",
    get,
  );

  expect(calls).toEqual([
    {
      url: "https://api.github.com/repos/harbor/web/actions/runs/7/rerun-failed-jobs",
      method: "POST",
      body: undefined,
    },
    { url: "https://api.github.com/repos/harbor/web/actions/runs/7/rerun", method: "POST", body: undefined },
    { url: "https://api.github.com/repos/harbor/web/actions/runs/7/cancel", method: "POST", body: undefined },
    {
      url: "https://api.github.com/repos/harbor/web/actions/workflows/9/dispatches",
      method: "POST",
      body: JSON.stringify({ ref: "main", inputs: { env: "staging" } }),
    },
  ]);
});

it("parses workflow_dispatch inputs from workflow YAML and reads dispatchable definitions", async () => {
  const yaml = [
    "name: Deploy",
    "on:",
    "  push:",
    "    branches: [main]",
    "  workflow_dispatch:",
    "    inputs:",
    "      environment:",
    '        description: "Target environment"',
    "        required: true",
    "        type: choice",
    "        default: staging",
    "        options:",
    "          - staging",
    "          - production",
    "      dry_run:",
    "        description: Dry run only",
    "        type: boolean",
    "        default: false",
    "jobs:",
    "  deploy: {}",
  ].join("\n");

  expect(parseWorkflowDispatch(yaml)).toEqual([
    {
      name: "environment",
      description: "Target environment",
      required: true,
      type: "choice",
      default: "staging",
      options: ["staging", "production"],
    },
    {
      name: "dry_run",
      description: "Dry run only",
      type: "boolean",
      default: "false",
    },
  ]);
  expect(parseWorkflowDispatch("on: [push, pull_request]\njobs: {}")).toBeNull();
  expect(parseWorkflowDispatch("on: workflow_dispatch\njobs: {}")).toEqual([]);

  const { get } = github({
    [WEB]: () => ({ default_branch: "main" }),
    [`${WEB}/actions/workflows`]: () => ({
      workflows: [
        { id: 9, name: "Deploy", path: ".github/workflows/deploy.yml", state: "active" },
        { id: 10, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
      ],
    }),
    [`${WEB}/contents/.github/workflows/deploy.yml`]: () => new Response(yaml, { status: 200 }),
    [`${WEB}/contents/.github/workflows/ci.yml`]: () => new Response("on: push\njobs: {}", { status: 200 }),
  });
  const defs = await readDefinitions({ "501": "harbor/web" }, "tok", get, noRunsKnown());
  expect(defs).toHaveLength(1);
  expect(defs[0]).toMatchObject({
    organization: "harbor/web",
    repository: "web",
    pipelineId: 9,
    name: "Deploy",
    defaultBranch: "main",
  });
  expect(defs[0]?.inputs).toHaveLength(2);
});
