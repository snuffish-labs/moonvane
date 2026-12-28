// The GH-* boards' pull requests on GitHub, beside the PL-* boards' on Azure DevOps. All made up. Claude reads none of
// GitHub's yet, so they have no first read.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { gitHubIssues } from "../../src/renderer/example/github-issues.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const REPOSITORIES = { atlas: "501", "tidy-cli": "504" };
const [me, tove, mira] = [
  { id: "sam-lind", name: "Sam Lind" },
  { id: "tove", name: "Tove N." },
  { id: "mira", name: "Mira K." },
];
const asked = (who: { id: string; name: string }, vote: InboxPull["reviewers"][number]["vote"] = 0) => ({
  ...who,
  vote,
  required: false,
});
const check = { id: "c1", name: "test", about: "build", state: "passed", blocking: false } as const;

type Its = Pick<InboxPull, "id" | "title" | "author" | "source" | "group" | "reviewers"> & Partial<InboxPull>;
function on(repository: keyof typeof REPOSITORIES, now: number, age: number, its: Its): InboxPull {
  return {
    host: "github",
    organization: "example-labs",
    project: "example-labs",
    projectId: "example-labs",
    repository,
    repositoryId: REPOSITORIES[repository],
    created: new Date(now - age - 60_000).toISOString(),
    draft: false,
    target: "main",
    head: "a".repeat(40),
    conflicts: false,
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [check] },
    stats: { files: 3, added: 24, removed: 6 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    url: `https://github.com/example-labs/${repository}/pull/${its.id}`,
    me: me.id,
    askedAs: its.group === "yours" ? null : me.id,
    firstRead: null,
    toWorkThrough: its.group === "yours" ? 0 : null,
    ...its,
  };
}

const pulls = (now: number): InboxPull[] => [
  on("atlas", now, 5 * HOUR, {
    id: 214,
    title: "Tiles: keep the last zoom level while the next one loads",
    author: mira,
    source: "keep-last-zoom",
    group: "waiting",
    reviewers: [asked(me), asked(tove, 10)],
    stats: { files: 6, added: 118, removed: 24 },
    about: {
      description: "The old tiles stay until the new ones are drawn.",
      workItems: [
        {
          id: 198,
          title: "Map flickers when you zoom out",
          url: "https://github.com/example-labs/atlas/issues/198",
        },
      ],
      titlesError: null,
    },
  }),
  on("atlas", now, 2 * DAY, {
    id: 209,
    title: "Offline: remove a downloaded region after 30 days",
    author: tove,
    source: "expire-regions",
    group: "waiting",
    reviewers: [asked(me)],
  }),
  on("atlas", now, DAY, {
    id: 217,
    title: "Search: find a place by its coordinates",
    author: me,
    source: "search-coordinates",
    group: "yours",
    reviewers: [asked(tove, -5)],
    toWorkThrough: 2,
    comments: { open: 2, yours: { answered: 0, all: 0 } },
  }),
  on("tidy-cli", now, 3 * DAY, {
    id: 87,
    title: "Say which file could not be read",
    author: me,
    source: "name-the-file",
    group: "yours",
    reviewers: [asked(mira, 10)],
  }),
];

/** Those of the boards on Azure DevOps. */
const ON_AZURE = [1466, 1482, 1475, 1459, 1477, 1480, 1456, 1486, 1487, 1485];
export const azurePulls = (now: number) => pullList(now).filter((p) => ON_AZURE.includes(p.id));

export const gitHubRead = (now: number): GitHubState => ({
  state: "on",
  read: {
    account: { id: 7, login: "sam-lind", name: "Sam Lind" },
    at: new Date(now - 60_000).toISOString(),
    pulls: { "501": 3, "504": 1 },
    open: pulls(now),
    issues: gitHubIssues(now),
    missing: [],
    missingIssues: [],
    ...{ discussions: [], missingDiscussions: [], builds: [], missingBuilds: [] },
  },
  error: null,
});
