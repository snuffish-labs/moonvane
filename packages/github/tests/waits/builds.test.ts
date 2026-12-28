import { expect, it } from "vitest";
import { RateLimited } from "../../src/api/ask.js";
import { type KnownSteps, readBuilds } from "../../src/waits/builds.js";

const NOW = new Date("2026-12-20T12:00:00Z");
const SHA = "a".repeat(40);
const WEB = "/repos/harbor/web/actions";
const run = (id: number, extra: object = {}) => ({
  id,
  name: "Checks",
  head_branch: "fix/183-refunds",
  head_sha: SHA,
  head_repository: { id: 501 },
  workflow_id: 9,
  status: "completed",
  conclusion: "failure",
  updated_at: "2026-12-19T09:05:00Z",
  html_url: `https://github.com/harbor/web/actions/runs/${id}`,
  ...extra,
});
const mine = (checks: object[] = [], extra: object = {}) => ({
  number: 184,
  url: "https://github.com/harbor/web/pull/184",
  headRefName: "fix/183-refunds",
  headRepository: { databaseId: 501 },
  repository: { databaseId: 501, nameWithOwner: "harbor/web" },
  closingIssuesReferences: {
    nodes: [
      { number: 183, repository: { nameWithOwner: "harbor/web" } },
      { number: 7, repository: { nameWithOwner: "harbor/docs" } },
    ],
  },
  commits: { nodes: [{ commit: { oid: SHA, statusCheckRollup: { contexts: { nodes: checks } } } }] },
  ...extra,
});
const JOBS = {
  jobs: [
    { id: 60, name: "lint", conclusion: "success", completed_at: "2026-12-19T09:01:00Z", steps: [] },
    {
      id: 61,
      name: "test",
      conclusion: "failure",
      completed_at: "2026-12-19T09:04:30Z",
      steps: [
        {
          ...{ number: 1, name: "Set up", conclusion: "success" },
          ...{ started_at: "2026-12-19T09:00:00Z", completed_at: "2026-12-19T09:00:59Z" },
        },
        {
          ...{ number: 4, name: "Run npm test", conclusion: "failure" },
          ...{ started_at: "2026-12-19T09:01:00Z", completed_at: "2026-12-19T09:04:20Z" },
        },
      ],
    },
  ],
};
const LOG = [
  "\uFEFF2026-12-19T09:00:10.1234567Z ##[error]a step that may fail",
  "2026-12-19T09:01:02.1234567Z ##[group]Run npm test",
  "2026-12-19T09:04:19.1234567Z  ✗ stops after five tries",
  "2026-12-19T09:04:20.9234567Z ##[error]Process completed with exit code 1.",
  "2026-12-19T09:04:25.1234567Z Post job cleanup.",
].join("\n");

type Answers = {
  pulls?: object[];
  /** The runs you started, and those of the same workflow and branch. */
  yours?: object[];
  same?: object[];
  branch?: object | null;
  rest?: Record<string, () => Response>;
};
function github({ pulls = [mine()], yours = [run(1)], same = yours, branch = null, rest = {} }: Answers) {
  const asked: string[] = [];
  const answers: Record<string, () => Response> = {
    [`${WEB}/runs`]: () => Response.json({ workflow_runs: yours }),
    [`${WEB}/workflows/9/runs`]: () => Response.json({ workflow_runs: same }),
    [`${WEB}/jobs/61/logs`]: () => new Response(LOG),
    ...rest,
  };
  const jobs = (at: string) => (at.endsWith("/jobs") ? Response.json(JOBS) : new Response(null, { status: 404 }));
  const get = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/graphql")) {
      const { variables } = JSON.parse(String(init.body));
      if (variables.ref) asked.push(variables.ref);
      const search = { pageInfo: { hasNextPage: false }, nodes: pulls };
      return Response.json({ data: variables.ref ? { repository: branch } : { search } });
    }
    const path = url.replace("https://api.github.com", "");
    asked.push(path);
    const [at = ""] = path.split("?");
    return answers[at]?.() ?? jobs(at);
  }) as unknown as typeof fetch;
  return { asked, get };
}
const reading = (answers: Answers, known: KnownSteps = new Map()) => {
  const { asked, get } = github(answers);
  return readBuilds(["501"], { "501": "harbor/web" }, "sam-l", "made-up", get, known, NOW).then((r) => ({
    ...r,
    asked,
  }));
};

it("reads a failed run on your pull request's branch, with the step that failed and its log alone", async () => {
  const { builds, missing, asked } = await reading({});
  expect(asked[0]).toBe(`${WEB}/runs?actor=sam-l&created=%3E%3D2026-12-06T12%3A00%3A00Z&per_page=100`);
  expect(missing).toEqual([]);
  expect(builds).toEqual([
    {
      ...{ organization: "harbor/web", project: "web", repositoryId: "501", repository: "web" },
      ...{ id: 1, pipeline: "Checks", branch: "fix/183-refunds", pull: 184, items: [183], commit: SHA },
      ...{ finished: "2026-12-19T09:05:00Z", url: "https://github.com/harbor/web/actions/runs/1" },
      step: {
        name: "Run npm test",
        log: "##[group]Run npm test\n ✗ stops after five tries\n##[error]Process completed with exit code 1.",
        cut: false,
        page: "/job/61#step:4:1",
      },
    },
  ]);
});

it("drops a failed run once a later one passes, whoever ran it, and not for one that was cancelled", async () => {
  expect((await reading({ yours: [run(1), run(2, { conclusion: "success" })] })).builds).toEqual([]);
  expect((await reading({ same: [run(1), run(2, { conclusion: "success" })] })).builds).toEqual([]);
  const cancelled = [run(1), run(2, { conclusion: "cancelled" }), run(3, { conclusion: "skipped" })];
  expect((await reading({ yours: cancelled })).builds.map((b) => b.id)).toEqual([1]);
});

it("takes a branch without a pull request as yours, but not everyone's, a teammate's or one that is gone", async () => {
  const branch = (by: string[], main = "main") => ({
    defaultBranchRef: { name: main },
    ref: { associatedPullRequests: { nodes: by.map((login) => ({ author: { login } })) } },
  });
  const pull = async (on: object, yours = [run(1)]) =>
    (await reading({ pulls: [], yours, branch: on })).builds.map((b) => [b.id, b.pull]);
  expect(await pull(branch([]))).toEqual([[1, null]]);
  expect(await pull(branch([], "fix/183-refunds"))).toEqual([]);
  expect(await pull(branch(["mira-k"]))).toEqual([]);
  expect(await pull({ ...branch([]), ref: null })).toEqual([]);
  expect(await pull(branch([]), [run(1, { head_repository: { id: 900 } })])).toEqual([]);
});

it("tells a fork's branch from one of the same name in the repository", async () => {
  const fork = [mine([], { headRefName: "main", headRepository: { databaseId: 900 } })];
  const branch = { defaultBranchRef: { name: "main" }, ref: { associatedPullRequests: { nodes: [] } } };
  const on = async (id: number) => {
    const yours = [run(1, { head_branch: "main", head_repository: { id } })];
    return (await reading({ pulls: fork, yours, branch })).builds.map((b) => b.pull);
  };
  expect(await on(900)).toEqual([184]);
  expect(await on(501)).toEqual([]);
});

it("gives a failed check from elsewhere a link, and leaves GitHub's own and those that passed to the rest", async () => {
  const at = "2026-12-19T10:00:00Z";
  const check = { __typename: "CheckRun", conclusion: "FAILURE", completedAt: at, checkSuite: { workflowRun: null } };
  const { builds } = await reading({
    yours: [],
    pulls: [
      mine([
        { ...check, databaseId: 70, name: "Scan", detailsUrl: "https://scan.example/70" },
        { ...check, databaseId: 71, name: "Passed", conclusion: "SUCCESS" },
        { ...check, databaseId: 72, name: "test", checkSuite: { workflowRun: { id: "W" } } },
        { ...check, databaseId: 73, name: "Long ago", completedAt: "2026-10-19T10:00:00Z" },
        { __typename: "StatusContext", context: "deploy/preview", state: "ERROR", createdAt: at, targetUrl: null },
      ]),
    ],
  });
  expect(builds.map((b) => [b.id, b.pipeline, b.url, b.pull, b.step, b.elsewhere])).toEqual([
    [70, "Scan", "https://scan.example/70", 184, null, true],
    [0, "deploy/preview", "https://github.com/harbor/web/pull/184/checks", 184, null, true],
  ]);
});

it("says why a log couldn't be read, and reads one it has only once", async () => {
  const gone = { [`${WEB}/jobs/61/logs`]: () => new Response(null, { status: 410 }) };
  expect((await reading({ rest: gone })).builds[0]?.step).toEqual({ error: "GitHub answered 410" });
  const known: KnownSteps = new Map();
  await reading({}, known);
  const { asked, builds } = await reading({}, known);
  expect(asked.some((path) => path.includes("/jobs"))).toBe(false);
  expect(builds[0]?.step).toMatchObject({ name: "Run npm test" });
});

it("has no step for a run whose workflow never started", async () => {
  const rest = { [`${WEB}/runs/1/jobs`]: () => Response.json({ jobs: [] }) };
  const yours = [run(1, { conclusion: "startup_failure" })];
  expect((await reading({ yours, rest })).builds[0]?.step).toBeNull();
});

it("names a repository whose runs can't be read, and stops when GitHub asks it to wait", async () => {
  const refused = (status: number) => ({ [`${WEB}/runs`]: () => new Response(null, { status }) });
  expect(await reading({ rest: refused(500) })).toMatchObject({
    builds: [],
    missing: ["Runs in harbor/web couldn't be read: GitHub answered 500"],
    unread: [{ repositoryId: "501", run: null }],
  });
  const lint = run(2, { workflow_id: 10, name: "Lint" });
  const some = await reading({ yours: [run(1), lint], same: [run(1)] });
  expect(some.builds.map((b) => b.id)).toEqual([1]);
  expect(some.unread).toEqual([{ repositoryId: "501", run: { pipeline: "Lint", branch: "fix/183-refunds" } }]);
  await expect(reading({ rest: refused(429) })).rejects.toThrow(RateLimited);
});

it("shows the job that failed first, whole when no step of it failed or its lines have no times", async () => {
  const [, test] = JOBS.jobs;
  const lost = { ...test, name: "deploy", completed_at: "2026-12-19T09:02:00Z", id: 62, steps: undefined };
  const jobs = (...some: unknown[]) => ({ [`${WEB}/runs/1/jobs`]: () => Response.json({ jobs: some }) });
  const log = (id: number, text: string) => ({ [`${WEB}/jobs/${id}/logs`]: () => new Response(text) });
  const first = await reading({ rest: { ...jobs(test, lost), ...log(62, "The runner was lost") } });
  expect(first.builds[0]?.step).toEqual({ name: "deploy", log: "The runner was lost", cut: false, page: "/job/62" });
  const plain = await reading({ rest: log(61, "No times here") });
  expect(plain.builds[0]?.step).toMatchObject({ name: "Run npm test", log: "No times here" });
});

it("stops when GitHub asks it to wait while it reads a log, rather than keep that as the log's error", async () => {
  const known: KnownSteps = new Map();
  const rest = { [`${WEB}/jobs/61/logs`]: () => new Response(null, { status: 429 }) };
  await expect(reading({ rest }, known)).rejects.toThrow(RateLimited);
  expect(known.size).toBe(0);
});
