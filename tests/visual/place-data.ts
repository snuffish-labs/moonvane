// What the PW-* boards have in several places: discussions in a project on Azure DevOps and two repositories on GitHub,
// the open issues of one of them, what waits on you there and your past sessions. All made up.

import type { Discussion, NewComment, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import type { FoundIssue } from "@moonvane/github/protocol";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { gitHubIssues } from "../../src/renderer/example/github-issues.js";
import { THREADS } from "../../src/renderer/example/thread-data.js";
import type { Waiting } from "../../src/shared/cards.js";
import type { PastDecision, PastSession } from "../../src/shared/ipc.js";
import { inAzure, onGitHub } from "../../src/shared/place.js";
import { details } from "../renderer/devops/work-item-details.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (now: number, ms: number) => new Date(now - ms - 1000).toISOString();

type Its = Pick<Discussion, "id" | "title" | "waits"> & {
  repository: string;
  who: string;
  text: string;
  hours: number;
};
function thread(now: number, { repository, who, text, hours, ...its }: Its): Discussion {
  const author = who === "You" ? { name: "Sam N.", you: true as const } : { name: who };
  const created = ago(now, hours * HOUR);
  return {
    organization: `example-labs/${repository}`,
    project: repository,
    type: "Bug",
    url: `https://github.com/example-labs/${repository}/issues/${its.id}`,
    with: who === "You" ? { name: "Mira K." } : author,
    comments: [{ id: 1, author, text: { format: "markdown", text }, created, edited: false }],
    comment: { id: 1, author, text, created },
    mention: its.waits === "you" ? "new" : null,
    ...its,
  };
}

export const threadsInPlaces = (now: number): Discussion[] => [
  ...THREADS.slice(0, 4),
  ...THREADS.slice(5, 6),
  thread(now, {
    ...{ repository: "atlas", id: 187, title: "Paste coordinates into search", waits: "you", who: "Mira K.", hours: 6 },
    text: "Should 59,33 and 59.33 both work, or only the way the phone writes it?",
  }),
  thread(now, {
    ...{ repository: "tidy-cli", id: 81, title: "Write down which settings files are read", waits: "you" },
    ...{ who: "Ivo P.", hours: 50, text: "Is the one in the home folder read before the project’s?" },
  }),
  thread(now, {
    ...{ repository: "atlas", id: 193, title: "Route line is cut at the edge of a tile", waits: "others", who: "You" },
    ...{ hours: 30, text: "Do you still see it with the new tiles?" },
  }),
];

const issue = (now: number, id: number, type: string, title: string, state: string, days: number): FoundIssue => ({
  organization: "example-labs/atlas",
  project: "atlas",
  ...{ id, type, title, state, category: state === "In progress" ? "inProgress" : "proposed" },
  sprint: "atlas\\v2.4",
  ...{ created: ago(now, days * DAY), changed: ago(now, days * DAY) },
  assigned: id % 3 === 1 ? { id: "7", name: "Sam N.", you: true } : id % 3 === 2 ? { id: "8", name: "Mira K." } : null,
  parent: null,
  url: `https://github.com/example-labs/atlas/issues/${id}`,
});

export const issuesOfAtlas = (now: number): FoundIssue[] => [
  issue(now, 211, "Bug", "Scale bar shows miles after a restart", "Todo", 1),
  issue(now, 208, "Feature", "Draw a circle around a place", "Backlog", 2),
  ...gitHubIssues(now)
    .filter((i) => i.project === "atlas")
    .map((i) => ({ ...issue(now, i.id, i.type, i.title, i.state, 3), sprint: i.sprint }))
    .sort((a, b) => b.id - a.id),
  issue(now, 203, "Task", "Measure how long the first map takes", "Backlog", 4),
  issue(now, 198, "Bug", "Map flickers when you zoom out", "In progress", 5),
  issue(now, 190, "Feature", "Keep the last ten places you looked for", "Todo", 6),
  issue(now, 176, "Bug", "Labels cover each other in a small window", "Backlog", 9),
];

/** Each one's own page, for the panel beside the list. */
export const pagesOf = (
  items: readonly (Pick<WorkItemDetails, "organization" | "project" | "id" | "type" | "title"> &
    Partial<WorkItemDetails>)[],
): Record<number, WorkItemDetails> => Object.fromEntries(items.map((i) => [i.id, details(i.id, { ...i })]));

const ATLAS = onGitHub("example-labs", "atlas");
const FOLDERS = {
  atlas: { cwd: "/Users/me/Projects/atlas", place: ATLAS },
  "shop-api": { cwd: "/Users/me/work/shop-api", place: inAzure("shop", "Payments") },
  "tidy-cli": { cwd: "/Users/me/Projects/tidy-cli", place: onGitHub("example-labs", "tidy-cli") },
};

/** Three things that wait in atlas, and four in the other places. */
export function needsInPlaces(now: number) {
  const session = (id: string, title: string, folder: keyof typeof FOLDERS): SessionInfo => ({
    ...{ id, title, state: "running", startedAt: now - HOUR },
    ...FOLDERS[folder],
  });
  const ask = (sessionId: string, minutes: number, question: string, options: [string, string][]): Waiting => ({
    ...{ sessionId, since: now - minutes * 60_000 },
    card: {
      ...{ id: `q${sessionId}`, kind: "question" },
      questions: [
        {
          ...{ question, header: "Format", multiSelect: false },
          options: options.map(([label, description]) => ({ label, description })),
        },
      ],
    },
  });
  const comment: NewComment = {
    ...{ organization: "example-labs", repositoryId: "501", pull: 217, thread: 8, comment: 1, author: "Tove N." },
    ...{ title: "Search: find a place by its coordinates", path: "src/search/parse-place.ts", line: 31 },
    text: "Does this take a comma as the decimal sign? People here write 59,33 when they copy a place.",
    published: ago(now, 8 * 60_000),
  };
  return {
    sessions: [
      session("1", "Coordinates in search", "atlas"),
      session("2", "Refund reasons", "shop-api"),
      session("3", "Settings docs", "tidy-cli"),
    ],
    waiting: [
      ask("1", 14, "Which formats should the search take?", [
        ["Decimal degrees", "59.33, 18.07, as most sites write it."],
        ["Degrees and minutes too", "Also 59°20′N 18°4′E, as on paper maps."],
      ]),
      ask("2", 9, "Which reasons can a refund have?", []),
      ask("3", 5, "Which file comes first?", []),
    ],
    comments: [comment],
    talks: threadsInPlaces(now).filter((d) => [187, 81, 9012].includes(d.id)),
  };
}

/** Past sessions of five in atlas, two of which decided something, and two in a folder that is on neither service. */
export function pastInPlaces(now: number) {
  const one = (
    i: number,
    title: string,
    minutes: number,
    of: Pick<PastSession, "cwd" | "place">,
    decisions = 0,
  ): PastSession => ({
    ...{ sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1b${10 + i}`, title, lastModified: now - minutes * 60_000 },
    ...{ gitBranch: "main", screens: 0, decisions, repository: of.cwd, ...of },
  });
  const dots = { cwd: "/Users/me/dotfiles", place: { id: "/Users/me/dotfiles", name: "dotfiles" } };
  const decided = (i: number, topic: string, minutes: number): PastDecision => ({
    ...{ sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1b${10 + i}`, id: topic, topic, at: now - minutes * 60_000 },
    ...{ date: "2026-12-27", status: "active", picked: ["Yes"], recommendation: null, options: [] },
    ...{ comments: [], note: "", dsl: "", data: {} },
    surface: {
      ...{ kind: "surface", id: "s", args: [], props: {}, children: [] },
      span: { line: 1, col: 1, endLine: 1, endCol: 1 },
    },
  });
  return {
    past: [
      one(0, "Coordinates in search", 24, FOLDERS.atlas),
      one(5, "Shorter prompt", 90, dots, 1),
      one(1, "Tiles flicker on zoom", 26 * 60, FOLDERS.atlas, 1),
      one(2, "Offline regions", 50 * 60, FOLDERS.atlas, 1),
      one(6, "New aliases", 70 * 60, dots),
      one(3, "Compass after a turn", 4 * 24 * 60, FOLDERS.atlas),
      one(4, "Street names along streets", 6 * 24 * 60, FOLDERS.atlas),
    ],
    decisions: JSON.stringify([
      decided(1, "Tile cache", 26 * 60),
      decided(2, "Region size", 50 * 60),
      decided(5, "Prompt colours", 95),
    ]),
    preview: {
      first: "Let people paste coordinates into the search field.",
      recent: [
        {
          role: "assistant" as const,
          text: "The search takes 59.33, 18.07 now. A comma as the decimal sign is still open.",
        },
      ],
    },
  };
}
