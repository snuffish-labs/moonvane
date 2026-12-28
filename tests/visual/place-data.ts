// What the PW-* boards have in several places: discussions in a project on Azure DevOps and two repositories on GitHub,
// and the open issues of one of them. All made up.

import type { Discussion, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import type { FoundIssue } from "@moonvane/github/protocol";
import { gitHubIssues } from "../../src/renderer/example/github-issues.js";
import { THREADS } from "../../src/renderer/example/thread-data.js";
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
