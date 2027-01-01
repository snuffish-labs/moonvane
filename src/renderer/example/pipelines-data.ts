// Made-up runs of pipelines in both places (board PI-runs), and what the picked ones did.

import type { PipelineRun, RunDetails, RunJob, RunLog, RunPart, RunState } from "@moonvane/pulls/protocol";
import type { BothRuns } from "../../shared/ipc.js";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NO_TROUBLE = { error: null, signInRefused: false, offline: false, next: null } as const;

type Its = {
  id: number;
  title: string;
  repository: string;
  pipeline: string;
  by: string;
  state: RunState;
  /** How long ago it was asked for, and how long it took, in milliseconds. */
  ago: number;
  took?: number;
} & Partial<PipelineRun>;

/** A run in Azure DevOps when its repository starts with `shop-`, else one on GitHub. */
function run(now: number, { ago, took, ...its }: Its): PipelineRun {
  const { repository, id } = its;
  const azure = repository.startsWith("shop-");
  const queued = now - ago;
  const at = (ms: number) => new Date(ms).toISOString();
  return {
    organization: azure ? "shop" : `example-labs/${repository}`,
    project: azure ? "Payments" : repository,
    repositoryId: repository,
    pipelineId: its.pipeline.length,
    number: String(id),
    ...{ branch: "main", fork: null, onDefault: its.pull == null, pull: null, scheduled: false, commit: "7c1e09b4d2" },
    ...{ jobs: null, failedIn: null, waited: 0 },
    queued: at(queued),
    started: its.state === "queued" ? null : at(queued),
    finished: took === undefined ? null : at(queued + took),
    url: azure
      ? `https://dev.azure.com/shop/Payments/_build/results?buildId=${id}`
      : `https://github.com/example-labs/${repository}/actions/runs/${id}`,
    ...its,
  };
}

const PASTE = "Paste a link to open a place";
const ended = (since: number, took: number) => ({ ago: since + took, took });
const runsOf = (now: number): PipelineRun[] => {
  const each: Its[] = [
    {
      ...{ id: 812, title: PASTE, repository: "atlas", pipeline: "CI", by: "mira-k", state: "running" },
      ...{ ago: 4 * MINUTE, jobs: { done: 3, of: 5 } },
    },
    {
      ...{ id: 3131, title: "Retry declined card payments", repository: "shop-api", pipeline: "api-ci", by: "Sam L." },
      ...{ state: "running", ago: 2 * MINUTE, jobs: { done: 1, of: 4 }, pull: 1493, branch: "feature/retry" },
    },
    {
      ...{ id: 96, title: PASTE, repository: "atlas", pipeline: "Package", by: "mira-k", state: "queued" },
      ago: 4 * MINUTE,
    },
    {
      ...{ id: 3127, title: "Show VAT on every line", repository: "shop-web", pipeline: "web-ci", by: "Anna L." },
      ...{ state: "failed", failedIn: "Run the unit tests", ...ended(12 * MINUTE, 246 * SECOND) },
    },
    {
      ...{ id: 809, title: "Turn the compass with the map", repository: "atlas", pipeline: "CI", by: "tom-n" },
      ...{ state: "failed", failedIn: "Type check", pull: 212, branch: "compass" },
      ...ended(HOUR + MINUTE, 69 * SECOND),
    },
    {
      ...{ id: 811, title: "Cut the route at the tile's edge", repository: "atlas", pipeline: "CI", by: "sam-l" },
      ...{ state: "passed", pull: 214, branch: "route-edge", ...ended(26 * MINUTE, 362 * SECOND) },
    },
    {
      ...{ id: 3125, title: "Log why a refund was refused", repository: "shop-api", pipeline: "api-ci" },
      ...{ by: "Mikael B.", state: "passed", ...ended(48 * MINUTE, 460 * SECOND) },
    },
    {
      ...{ id: 41, title: "Read settings from one file", repository: "tidy-cli", pipeline: "Test", by: "sam-l" },
      ...{ state: "passed", ...ended(2 * HOUR, 91 * SECOND) },
    },
    {
      ...{ id: 3098, title: "Nightly", repository: "shop-api", pipeline: "e2e-nightly", by: "Azure Pipelines" },
      ...{ scheduled: true, state: "passed", ...ended(9 * HOUR, 22 * MINUTE) },
    },
    {
      ...{ id: 40, title: "Update dependencies", repository: "tidy-cli", pipeline: "Test", by: "dependabot" },
      ...{ state: "passed", pull: 90, branch: "dependabot/npm", ...ended(11 * HOUR, 88 * SECOND) },
    },
  ];
  return each.map((its) => run(now, its));
};
/** What passed a while ago: one last week, and five over 30 days ago. */
const olderOf = (now: number): PipelineRun[] => {
  const each: Its[] = [
    {
      ...{ id: 37, title: "Say which file is read", repository: "tidy-cli", pipeline: "Lint all", by: "sam-l" },
      ...{ state: "passed", ...ended(6 * DAY, 52 * SECOND) },
    },
    {
      ...{
        id: 2610,
        title: "Round refunds to whole cents",
        repository: "shop-api",
        pipeline: "api-nightly-2",
        by: "Sam L.",
      },
      ...{ state: "passed", ...ended(38 * DAY, 7 * MINUTE) },
    },
    {
      ...{ id: 22, title: "Build the docs", repository: "tidy-cli", pipeline: "Docs site", by: "sam-l" },
      ...{ state: "passed", ...ended(94 * DAY, 75 * SECOND) },
    },
    {
      ...{ id: 590, title: "Try the new map tiles", repository: "atlas", pipeline: "CI", by: "tom-n" },
      ...{ state: "passed", branch: "tiles", onDefault: false, ...ended(127 * DAY, 340 * SECOND) },
    },
    {
      ...{ id: 1874, title: "Export orders as CSV", repository: "shop-web", pipeline: "web-ci", by: "Anna L." },
      ...{ state: "passed", branch: "feature/csv", onDefault: false, ...ended(214 * DAY, 250 * SECOND) },
    },
    {
      ...{ id: 1502, title: "First build", repository: "shop-labels", pipeline: "labels-ci", by: "Mikael B." },
      ...{ state: "passed", ...ended(256 * DAY, 130 * SECOND) },
    },
  ];
  return each.map((its) => run(now, its));
};

/** What ran in Azure DevOps and on GitHub, up to `now`. */
export const pipelineRuns = (now: number): BothRuns => bothOf(now, runsOf(now));

/** The same with pipelines that haven't run for long, which Pipelines folds to a line. */
export const withOldRuns = (now: number): BothRuns => bothOf(now, [...runsOf(now), ...olderOf(now)]);

function bothOf(now: number, all: PipelineRun[]): BothRuns {
  const read = { state: "synced" as const, at: new Date(now - 6 * SECOND).toISOString(), failures: [], ...NO_TROUBLE };
  const onGitHub = (r: PipelineRun) => r.organization.includes("/");
  return {
    azure: { ...read, items: all.filter((r) => !onGitHub(r)) },
    gitHub: { ...read, items: all.filter(onGitHub) },
  };
}

const START = Date.parse("2026-12-20T09:00:00Z");
/** A job or a step that took `took` seconds; null for one that goes on, or never ran. */
const part = (id: string, name: string, state: RunState, took: number | null): RunPart => ({
  ...{ id, name, state, started: took === null ? null : new Date(START).toISOString() },
  finished: took === null ? null : new Date(START + took * SECOND).toISOString(),
  log: took !== null,
});
const job = (id: string, name: string, state: RunState, took: number | null, steps: RunPart[] = []): RunJob => ({
  ...part(id, name, state, took),
  steps,
});

/** The jobs of the run on `main` that failed. */
export const FAILED_JOBS: RunDetails = {
  claudeReads: true,
  jobs: [
    job("lint", "Lint", "passed", 41, [part("lint-1", "Check the style", "passed", 38)]),
    job("test", "Test", "failed", 192, [
      part("test-1", "Install", "passed", 38),
      part("test-2", "Run the unit tests", "failed", 141),
    ]),
    job("build", "Build", "passed", 110, [part("build-1", "Build the site", "passed", 104)]),
    job("deploy", "Deploy to test", "skipped", null),
  ],
};

/** And the log of the step it failed in. */
export const FAILED_LOG: RunLog = {
  name: "Run the unit tests",
  cut: false,
  log: [
    "  ✓ cart keeps its lines (12 ms)",
    "  ✗ shows VAT per line",
    '    expected "25,00 kr"',
    '    received "25.00 kr"',
    "##[error]1 of 212 tests failed",
  ].join("\n"),
};
