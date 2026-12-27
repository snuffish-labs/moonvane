// The GH-* boards' pull requests on GitHub, beside the PL-* boards' on Azure DevOps. All made up. Claude reads none of
// GitHub's yet, so they have no first read.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { commented, pushed } from "../../src/renderer/example/needs-you-data.js";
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
    missing: [],
  },
  error: null,
});

/** The boards GH-merge and GH-queue: one of yours that can be merged, whose target has a merge queue or not. */
export const mergingOnGitHub = (now: number, hasQueue: boolean): GitHubState => {
  const state = gitHubRead(now);
  if (state.state === "off" || !state.read) return state;
  const merging = { ways: ["squash", "merge", "rebase"], first: "squash", deletesBranch: false } as const;
  const ready = {
    ...{ author: me, group: "yours", reviewers: [asked(tove, 10), asked(mira, 10)] },
    checks: {
      ...{ build: "passed", policies: { passed: 1, required: 1 } },
      list: [{ id: "review", name: "The review it needs", about: "votes", state: "passed", blocking: true }],
    },
  } satisfies Partial<InboxPull>;
  const how = (queue: NonNullable<InboxPull["merging"]>["queue"]) => ({
    merging: { ...merging, ways: [...merging.ways], queue },
  });
  const more = [
    on("atlas", now, DAY, {
      ...{ ...ready, id: 221, title: "Tiles: load the next ring before you pan to it", source: "next-ring" },
      ...how(hasQueue ? { state: "out" } : null),
    }),
    on("atlas", now, DAY, {
      ...{ ...ready, id: 219, title: "Labels: draw street names along their street", source: "street-names" },
      ...how({ state: "in", place: 2 }),
    }),
    on("atlas", now, DAY, {
      ...{ ...ready, id: 212, title: "Offline: pause a download and go on later", source: "pause-download" },
      ...how({ state: "thrown", why: "checks failed" }),
    }),
  ];
  return { ...state, read: { ...state.read, open: [...state.read.open, ...more] } };
};

/** What waits on the board GH-needs-you: a push and comments from one place, a comment from the other. */
export const waitingInBoth = (now: number) => {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const [push] = pushed;
  if (!push) throw new Error("NY-push has no push");
  const pull = { organization: "shop", repositoryId: "r1", repository: "shop-api", id: 1482, source: "retry" };
  return {
    sessions: [{ ...push, pull: { ...pull, title: "Retry failed card payments" } }],
    comments: [
      ...commented,
      {
        ...{ organization: "example-labs", repositoryId: REPOSITORIES.atlas, repository: "atlas", pull: 217 },
        ...{ title: "Search: find a place by its coordinates", thread: 31, comment: 1, author: tove.name },
        ...{ path: "src/search/parse-place.ts", line: 31, published: ago(8) },
        text: "Does this take a comma as the decimal sign? People here write 59,33 18,06.",
      },
    ],
  };
};

/** The board GH-yours: your own pull request with threads to work through, and comments on the whole of it. */
export const yoursOnGitHub = (now: number) => {
  const own = pulls(now).find((p) => p.id === 217);
  if (!own) throw new Error("GH-pulls has no #217");
  const said = (id: number, by: { id: string; name: string }, minutes: number, text: string, over = {}) => ({
    ...{ id, status: "active" as const, path: null, line: null, removed: false, iteration: null },
    comments: [
      { id, author: by.name, authorId: by.id, text, published: new Date(now - minutes * 60_000).toISOString() },
    ],
    ...over,
  });
  const at = (line: number) => ({ path: "src/search/parse-place.ts", line });
  const whole = { status: "comment" as const };
  const bot = { id: "size-bot", name: "size-bot" };
  return {
    own: {
      ...{
        id: "own",
        cwd: "/Users/me/pull-clones/example-labs/501-fix-217",
        state: "running" as const,
        startedAt: now,
      },
      own,
    },
    threads: [
      said(12, bot, 180, "Bundle size: 412.6 kB, 1.8 kB more than `main`.", whole),
      said(
        11,
        mira,
        40,
        "Nice. Does it also work with the format the old app exported, degrees and minutes? If not, can we say that in the help text?",
        whole,
      ),
      said(3, tove, 30, "Typo: longitute.", { ...at(12), status: "fixed" as const }),
      said(2, tove, 9, "A latitude over 90 should say so, not find nothing.", at(44)),
      said(1, tove, 8, "Does this take a comma as the decimal sign? People here write `59,33 18,06`.", at(31)),
    ],
    suggestions: [
      {
        thread: 1,
        step: "fix" as const,
        why: "The parser splits on a comma, so 59,33 becomes two numbers.",
        reply: "",
      },
      { thread: 2, step: "one-line" as const, why: "Say “Latitude goes from −90 to 90”.", reply: "" },
      {
        thread: 11,
        step: "answer" as const,
        why: "The help text doesn't say it.",
        reply: "Not yet: it reads decimal degrees only. I'll say so in the help text.",
      },
    ],
  };
};
