import { expect, it } from "vitest";
import { SignInRefused, Unreachable } from "../../src/api/get.js";
import {
  cancelRun,
  noRunsKnown,
  readDefinitions,
  readJobs,
  readLog,
  readRuns,
  rerunRun,
  triggerRun,
} from "../../src/runs/runs.js";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const SHA = "b".repeat(40);
const KEY = { organization: "shop", project: "Payments", id: 7 };
const build = (id: number, extra: object = {}) => ({
  ...{ id, buildNumber: `20261220.${id}`, status: "completed", result: "succeeded", reason: "individualCI" },
  ...{ definition: { id: 3, name: "api-ci" }, repository: { id: "r1", name: "shop-api", type: "TfsGit" } },
  ...{ sourceBranch: "refs/heads/main", sourceVersion: SHA, requestedFor: { displayName: "Mikael B." } },
  triggerInfo: { "ci.message": "Log why a refund was refused" },
  queueTime: `2026-12-20T11:0${id}:00Z`,
  startTime: `2026-12-20T11:0${id}:10Z`,
  finishTime: `2026-12-20T11:0${id}:50Z`,
  ...extra,
});
const RECORDS = [
  { id: "s1", type: "Stage", name: "Build", order: 1, state: "completed", result: "failed" },
  { id: "s2", type: "Stage", name: "Deploy", order: 2, state: "pending" },
  { id: "p2", parentId: "s2", type: "Phase", name: "To test", order: 1, state: "pending" },
  { id: "p1", parentId: "s1", type: "Phase", name: "Test", order: 1, state: "completed" },
  { id: "j2", parentId: "p2", type: "Job", name: "To test", order: 1, state: "pending" },
  {
    id: "j1",
    parentId: "p1",
    type: "Job",
    name: "Test",
    order: 1,
    state: "completed",
    result: "failed",
    log: { id: 9 },
  },
  {
    id: "t2",
    parentId: "j1",
    type: "Task",
    name: "npm test",
    order: 2,
    state: "completed",
    result: "failed",
    log: { id: 5 },
  },
  {
    id: "t1",
    parentId: "j1",
    type: "Task",
    name: "npm ci",
    order: 1,
    state: "completed",
    result: "succeededWithIssues",
    log: { id: 4 },
  },
];

type Answer = (url: URL) => unknown;
/** Azure DevOps by the project and the end of the path. */
function azure(answers: Record<string, Answer>, projects = ["Payments"]) {
  const asked: string[] = [];
  const all: Record<string, Answer> = {
    "/_apis/projects": () => ({ value: projects.map((name) => ({ name })) }),
    "/git/repositories": () => ({ value: [{ id: "r1", defaultBranch: "refs/heads/main" }] }),
    "/timeline": () => ({ records: RECORDS }),
    ...answers,
  };
  const get = (async (input: string) => {
    const url = new URL(input);
    asked.push(`${decodeURIComponent(url.pathname)}${url.searchParams.has("branchName") ? " main" : ""}`);
    const end = [...Object.keys(answers), ...Object.keys(all)].find((path) =>
      decodeURIComponent(url.pathname).endsWith(path),
    );
    const answer = end === undefined ? new Response("", { status: 404 }) : all[end]?.(url);
    return answer instanceof Response ? answer : Response.json(answer);
  }) as typeof fetch;
  return { asked, get };
}
const builds =
  (last: () => object[], onMain: () => object[] = () => []): Answer =>
  ({ searchParams }) => ({ value: searchParams.has("branchName") ? onMain() : last() });
const reading = (get: typeof fetch, known = noRunsKnown(), now = NOW, organizations = ["shop"]) =>
  readRuns(organizations, "Basic x", get, known, now);

it("reads everyone's builds, the last first, and main's own when the last ones don't reach it", async () => {
  const asked = {
    sourceBranch: "refs/pull/1493/merge",
    triggerInfo: { "pr.sourceBranch": "refs/heads/feature/retry", "pr.title": "Retry declined cards" },
  };
  const { get } = azure({
    "/build/builds": builds(
      () => [build(5, asked), build(3)],
      () => [build(3), build(1, { reason: "schedule" })],
    ),
  });
  const { runs, missing } = await reading(get);
  expect(missing).toEqual([]);
  expect(runs.map((r) => [r.id, r.title, r.branch, r.onDefault, r.pull, r.scheduled])).toEqual([
    [5, "Retry declined cards", "feature/retry", false, 1493, false],
    [3, "Log why a refund was refused", "main", true, null, false],
    [1, "Log why a refund was refused", "main", true, null, true],
  ]);
  expect(runs[1]).toMatchObject({
    ...{ organization: "shop", project: "Payments", repositoryId: "r1", repository: "shop-api", pipeline: "api-ci" },
    ...{ number: "20261220.3", by: "Mikael B.", commit: SHA, state: "passed", finished: "2026-12-20T11:03:50Z" },
    url: "https://dev.azure.com/shop/Payments/_build/results?buildId=3",
  });
});

it("reaches the other pipelines and the pull requests when one pipeline fills the last builds", async () => {
  const busy = Array.from({ length: 50 }, (_, i) =>
    build(100 + i, { definition: { id: 9, name: "merge-queue" }, queueTime: "2026-12-20T11:59:00Z" }),
  );
  const pull = build(2, { result: "failed", sourceBranch: "refs/pull/1493/merge", reason: "pullRequest" });
  const pushed = build(1, { result: "failed", sourceBranch: "refs/heads/feature/retry" });
  const { get } = azure({
    "/build/builds": ({ searchParams: asked }) => {
      if (asked.has("branchName")) return { value: [] };
      if (asked.get("reasonFilter") === "pullRequest") return { value: [pull] };
      return { value: asked.has("maxBuildsPerDefinition") ? [busy[0], pushed] : busy };
    },
  });
  const { runs } = await reading(get);
  expect(runs).toHaveLength(52);
  expect(runs.filter((r) => r.state === "failed").map((r) => [r.id, r.pull, r.branch])).toEqual([
    [2, 1493, null],
    [1, null, "feature/retry"],
  ]);
});

it("says a tag by its name, and a repository by its own where the build gives only its id", async () => {
  const { get } = azure({
    "/git/repositories": () => ({ value: [{ id: "r1", name: "shop-api", defaultBranch: "refs/heads/main" }] }),
    "/build/builds": builds(() => [
      build(5, { sourceBranch: "refs/tags/v2.1", repository: { id: "r1", type: "TfsGit" } }),
    ]),
  });
  const { runs } = await reading(get);
  expect(runs).toMatchObject([{ branch: "v2.1", repository: "shop-api", onDefault: false }]);
});

it("calls a build after its pipeline when Azure DevOps has no message with it", async () => {
  const { get } = azure({ "/build/builds": builds(() => [build(5, { triggerInfo: {} })]) });
  const { runs } = await reading(get);
  expect(runs).toMatchObject([{ title: "api-ci", pipeline: "api-ci", number: "20261220.5" }]);
});

it("follows a build from queued to running to failed", async () => {
  let now: object = { status: "notStarted", result: undefined, startTime: undefined, finishTime: undefined };
  const { asked, get } = azure({ "/build/builds": builds(() => [build(7, now)]) });
  const known = noRunsKnown();
  expect((await reading(get, known)).runs[0]).toMatchObject({ state: "queued", started: null, jobs: null });
  now = { status: "inProgress", result: undefined, finishTime: undefined };
  expect((await reading(get, known)).runs[0]).toMatchObject({
    ...{ state: "running", finished: null, jobs: { done: 1, of: 2 } },
  });
  now = { result: "failed" };
  expect((await reading(get, known)).runs[0]).toMatchObject({
    state: "failed",
    jobs: null,
    failedIn: "npm test",
  });
  asked.length = 0;
  await reading(get, known);
  expect(asked.filter((path) => path.endsWith("/timeline"))).toEqual([]);
});

it("leaves out how long a build stood still for an approval, as its checkpoints say, and asks once", async () => {
  // As Azure DevOps sends them: a stage's checkpoint lasts as long as its approval, and the first stage's ends before
  // the build starts.
  const during = (type: string, from: string, to: string | null) => ({
    ...{ id: `${type} ${from}`, type, name: type, state: "completed", result: "succeeded" },
    ...{ startTime: `2026-12-20T${from}Z`, finishTime: to && `2026-12-20T${to}Z` },
  });
  const records = [
    during("Checkpoint", "00:59:00", "00:59:30"),
    during("Job", "01:00:00", "01:10:00"),
    during("Checkpoint", "01:05:00", "09:00:00"),
    during("Checkpoint.Approval", "01:05:00", "09:00:00"),
    // Another stage waits at the same time, and a third runs meanwhile.
    during("Checkpoint", "01:10:00", "08:00:00"),
    during("Job", "02:00:00", "02:30:00"),
    during("Job", "09:00:00", "09:05:00"),
    during("Checkpoint", "09:05:00", null),
  ];
  const ran = { startTime: "2026-12-20T01:00:00Z", finishTime: "2026-12-20T09:05:00Z" };
  const { asked, get } = azure({
    "/build/builds": builds(() => [build(5, ran), build(4)]),
    "/timeline": () => ({ records }),
  });
  const known = noRunsKnown();
  // 01:10 to 09:00, without the half hour a job ran.
  const waited = 7 * 3_600_000 + 20 * 60_000;
  expect((await reading(get, known)).runs).toMatchObject([{ waited }, { waited: 0 }]);
  // Only the last one of a pipeline on a branch stands in the list.
  expect(asked.filter((path) => path.endsWith("/timeline"))).toEqual(["/shop/Payments/_apis/build/builds/5/timeline"]);
  asked.length = 0;
  expect((await reading(get, known)).runs).toMatchObject([{ waited }, { waited: 0 }]);
  expect(asked.filter((path) => path.endsWith("/timeline"))).toEqual([]);
});

it("names no failed step for a build that passed though a job of it failed", async () => {
  const { get } = azure({ "/build/builds": builds(() => [build(5, { result: "partiallySucceeded" })]) });
  expect((await reading(get)).runs).toMatchObject([{ state: "passed", failedIn: null }]);
});

it("asks for the waits of 50 builds that passed at a time", async () => {
  const many = Array.from({ length: 60 }, (_, i) => build(1, { id: i, definition: { id: i, name: `ci-${i}` } }));
  const { asked, get } = azure({ "/build/builds": builds(() => many) });
  const known = noRunsKnown();
  const count = () => asked.filter((path) => path.endsWith("/timeline")).length;
  await reading(get, known);
  expect(count()).toBe(50);
  await reading(get, known);
  expect(count()).toBe(60);
});

it("asks a project where nothing ran for a day only once in a while", async () => {
  const old = { queueTime: "2026-12-10T11:00:00Z" };
  const { asked, get } = azure(
    {
      "/shop/Payments/_apis/build/builds": builds(() => [build(1)]),
      "/shop/Archive/_apis/build/builds": builds(() => [build(2, old)]),
      "/shop/Empty/_apis/build/builds": builds(() => []),
    },
    ["Payments", "Archive", "Empty"],
  );
  const known = noRunsKnown();
  await reading(get, known);
  asked.length = 0;
  expect((await reading(get, known, NOW + 15_000)).runs.map((r) => r.project)).toEqual(["Payments", "Archive"]);
  expect(asked.filter((path) => path.includes("Archive") || path.includes("Empty"))).toEqual([]);
  expect(asked).toContain("/shop/Payments/_apis/build/builds");
  await reading(get, known, NOW + 6 * 60_000);
  expect(asked).toContain("/shop/Archive/_apis/build/builds");
});

it("says which builds it may not see, and brings the rest", async () => {
  const no = () => new Response("", { status: 403 });
  const { get } = azure(
    { "/shop/Payments/_apis/build/builds": builds(() => [build(1)]), "/shop/Secret/_apis/build/builds": no },
    ["Payments", "Secret"],
  );
  expect(await reading(get)).toMatchObject({ runs: [{ id: 1 }], missing: ["You may not see the builds in Secret."] });
  const none = azure({ "/build/builds": no });
  expect((await reading(none.get)).missing).toEqual([
    "The sign-in can't read the builds in shop. A token needs Build (Read).",
  ]);
});

it("tells a token without the right to builds from one that ran out", async () => {
  // Azure DevOps answers both with 401.
  const no = () => new Response("", { status: 401 });
  let projects: Answer = () => ({ value: [{ name: "Payments" }] });
  const { get } = azure({ "/build/builds": no, "/_apis/projects": (url) => projects(url) });
  const known = noRunsKnown();
  expect((await reading(get, known)).missing).toEqual([
    "The sign-in can't read the builds in shop. A token needs Build (Read).",
  ]);
  projects = no;
  await expect(reading(get, known)).rejects.toBeInstanceOf(SignInRefused);
});

it("shows a build whose commit isn't settled, and names one it can't read", async () => {
  const { get } = azure({
    "/build/builds": builds(() => [
      build(1, { status: "notStarted", sourceVersion: null }),
      build(2, { repository: null }),
    ]),
  });
  const { runs, missing } = await reading(get);
  expect(runs).toMatchObject([{ id: 1, commit: null, state: "queued" }]);
  expect(missing).toHaveLength(1);
  expect(missing[0]).toMatch(/^A build in Payments couldn't be read/);
});

it("goes on with the projects it knows when they can't be listed again", async () => {
  let fails = false;
  const { get } = azure({
    "/build/builds": builds(() => [build(1)]),
    "/_apis/projects": () => (fails ? new Response("", { status: 500 }) : { value: [{ name: "Payments" }] }),
  });
  const known = noRunsKnown();
  await reading(get, known);
  fails = true;
  const { runs, missing } = await reading(get, known, NOW + 6 * 60_000);
  expect(runs.map((r) => r.id)).toEqual([1]);
  expect(missing[0]).toMatch(/^The projects in shop couldn't be read/);
});

it("keeps a project's last builds when a later read of it fails", async () => {
  let fails = false;
  const answer = builds(() => [build(1)]);
  const { get } = azure({ "/build/builds": (url) => (fails ? new Response("", { status: 500 }) : answer(url)) });
  const known = noRunsKnown();
  await reading(get, known);
  fails = true;
  const { runs, missing } = await reading(get, known);
  expect(runs.map((r) => r.id)).toEqual([1]);
  expect(missing[0]).toMatch(/^Builds in Payments couldn't be read: Azure DevOps answered 500/);
});

it("names an organization that refuses the sign-in, and gives up when all do or none can be reached", async () => {
  const no = () => new Response("", { status: 401 });
  const { get } = azure({ "/bank/_apis/projects": no, "/shop/Payments/_apis/build/builds": builds(() => [build(1)]) });
  expect(await reading(get, noRunsKnown(), NOW, ["bank", "shop"])).toMatchObject({
    runs: [{ id: 1 }],
    missing: [`Builds in bank couldn't be read: ${new SignInRefused().message}`],
  });
  await expect(reading(azure({ "/_apis/projects": no }).get)).rejects.toBeInstanceOf(SignInRefused);
  const cause = Object.assign(new Error("no"), { code: "ENOTFOUND" });
  const none = (() => Promise.reject(new TypeError("fetch failed", { cause }))) as unknown as typeof fetch;
  await expect(reading(none)).rejects.toBeInstanceOf(Unreachable);
});

it("lists the jobs by stage with their steps in order, and none before the build starts", async () => {
  const { get } = azure({});
  const jobs = await readJobs(KEY, "Basic x", get);
  expect(jobs.map((j) => [j.name, j.state, j.log, j.steps.map((s) => [s.name, s.state])])).toEqual([
    [
      "Build › Test",
      "failed",
      true,
      [
        ["npm ci", "passed"],
        ["npm test", "failed"],
      ],
    ],
    ["Deploy › To test", "queued", false, []],
  ]);
  const early = azure({ "/timeline": () => new Response(null, { status: 204 }) });
  expect(await readJobs(KEY, "Basic x", early.get)).toEqual([]);
});

it("leaves out the stage Azure DevOps makes up, and copes with a pipeline that has none", async () => {
  const names = async (without: string[]) => {
    const records = RECORDS.filter((r) => !without.includes(r.id));
    return (await readJobs(KEY, "Basic x", azure({ "/timeline": () => ({ records }) }).get)).map((j) => j.name);
  };
  expect(await names(["s2", "p2", "j2"])).toEqual(["Test"]);
  expect(await names(["s1", "s2", "p2", "j2"])).toEqual(["Test"]);
});

it("reads a step's log, and says when there is none yet", async () => {
  const log = "2026-12-20T11:00:01.0000000Z  ✗ shows VAT per line\r\n2026-12-20T11:00:02.0000000Z ##[error]Failed";
  const { get } = azure({ "/logs/5": () => new Response(log, { headers: { "content-type": "text/plain" } }) });
  expect((await readLog(KEY, "t2", "Basic x", get)).log).toBe(" ✗ shows VAT per line\n##[error]Failed");
  await expect(readLog(KEY, "j2", "Basic x", get)).rejects.toThrow("It has no log yet");
});

it("retries failed jobs or queues a full build, cancels a build, and triggers a pipeline run", async () => {
  const calls: { url: string; method: string | undefined; body: string | undefined }[] = [];
  const get = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method, body: init?.body ? String(init.body) : undefined });
    return new Response(JSON.stringify({ id: 99 }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  const seen = {
    repositoryId: "r1",
    finished: "2026-12-20T11:01:50Z",
    pipelineId: 3,
    sourceBranch: "refs/heads/main",
    sourceVersion: SHA,
  };
  await rerunRun(KEY, true, seen, "Basic x", get);
  await rerunRun(KEY, false, seen, "Basic x", get);
  await cancelRun(KEY, "Basic x", get);
  await triggerRun(
    { organization: "shop", project: "Payments", pipelineId: 3, branch: "release/1.0", inputs: { env: "test" } },
    "Basic x",
    get,
  );

  expect(calls).toEqual([
    {
      url: "https://dev.azure.com/shop/Payments/_apis/build/builds/7?retry=true&api-version=7.1",
      method: "PATCH",
      body: "{}",
    },
    {
      url: "https://dev.azure.com/shop/Payments/_apis/build/builds?api-version=7.1",
      method: "POST",
      body: JSON.stringify({ definition: { id: 3 }, sourceBranch: "refs/heads/main", sourceVersion: SHA }),
    },
    {
      url: "https://dev.azure.com/shop/Payments/_apis/build/builds/7?api-version=7.1",
      method: "PATCH",
      body: JSON.stringify({ status: "cancelling" }),
    },
    {
      url: "https://dev.azure.com/shop/Payments/_apis/pipelines/3/runs?api-version=7.1",
      method: "POST",
      body: JSON.stringify({
        resources: { repositories: { self: { refName: "refs/heads/release/1.0" } } },
        templateParameters: { env: "test" },
      }),
    },
  ]);

  const { get: defGet } = azure({
    "/_apis/pipelines": () => ({ value: [{ id: 3, name: "api-ci" }] }),
  });
  const known = noRunsKnown();
  known.projects.set("shop", { at: NOW, names: ["Payments"] });
  const defs = await readDefinitions(["shop"], "Basic x", defGet, known);
  expect(defs).toEqual([
    {
      organization: "shop",
      project: "Payments",
      repository: "Payments",
      pipelineId: 3,
      name: "api-ci",
      defaultBranch: "main",
      inputs: [],
    },
  ]);
});
