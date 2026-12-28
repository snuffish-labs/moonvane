// Your open issues on GitHub on the GH-* boards. All made up.

import type { IssueRow } from "@moonvane/github/protocol";

const DAY = 24 * 60 * 60_000;
const REPOSITORIES = { atlas: "501", "tidy-cli": "504" };

type Its = Pick<IssueRow, "id" | "type" | "title" | "state" | "category"> & { milestone: string | null };
const on = (
  repository: keyof typeof REPOSITORIES,
  now: number,
  days: number,
  { milestone, ...its }: Its,
): IssueRow => ({
  organization: `example-labs/${repository}`,
  project: repository,
  repositoryId: REPOSITORIES[repository],
  changed: new Date(now - days * DAY - 1000).toISOString(),
  url: `https://github.com/example-labs/${repository}/issues/${its.id}`,
  sprint: milestone ? `${repository}\\${milestone}` : repository,
  ...its,
});

export const gitHubIssues = (now: number): IssueRow[] => [
  on("atlas", now, 0, {
    ...{ id: 187, type: "Feature", title: "Paste coordinates into search" },
    ...{ state: "In progress", category: "inProgress", milestone: "v2.4" },
  }),
  on("atlas", now, 1, {
    ...{ id: 205, type: "Bug", title: "Compass points the wrong way after a turn" },
    ...{ state: "Todo", category: "proposed", milestone: "v2.4" },
  }),
  on("atlas", now, 2, {
    ...{ id: 193, type: "Bug", title: "Route line is cut at the edge of a tile" },
    ...{ state: "In review", category: "resolved", milestone: "v2.4" },
  }),
  on("tidy-cli", now, 6, {
    ...{ id: 81, type: "Task", title: "Write down which settings files are read" },
    ...{ state: "Backlog", category: "proposed", milestone: null },
  }),
];
