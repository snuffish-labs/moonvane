// The page of an issue on GitHub, atlas 187 of the GH-* boards. All made up.

import type { SprintChoice, TaskSuggestion, Teammate } from "@moonvane/azure-devops/protocol";
import type { IssueDetails } from "@moonvane/github/protocol";

const DAY = 24 * 60 * 60_000;
const [me, tove, mira] = [
  { id: "sam-lind", name: "Sam Lind", you: true as const },
  { id: "tove", name: "Tove N." },
  { id: "mira", name: "Mira K." },
];
const ATLAS = "example-labs/atlas";
const markdown = (text: string) => ({ format: "markdown" as const, text });
const URL = "https://github.com/example-labs/atlas";
const near = (id: number, title: string, state: string, category: IssueDetails["category"]) => ({
  ...{ organization: ATLAS, id, type: "Task", title, state, category, assigned: category === "proposed" ? tove : me },
});

export const issuePage = (now: number): IssueDetails =>
  ({
    ...{ organization: ATLAS, project: "atlas", id: 187, type: "Feature", title: "Paste coordinates into search" },
    ...{ state: "In progress", category: "inProgress", assigned: me, rev: now, sprint: "atlas\\v2.4", createdBy: tove },
    description: markdown("Paste coordinates in any common format and the map goes there."),
    ...{ criteria: null, steps: null, severity: null, foundIn: null, remaining: null },
    related: {
      parent: { ...near(150, "Find a place faster", "In progress", "inProgress"), type: "Feature", criteria: null },
      children: [
        near(188, "Read degrees, minutes and seconds", "Done", "finished"),
        near(189, "Say so when the text isn't a place", "Todo", "proposed"),
      ],
    },
    comments: [
      {
        ...{ id: 1, author: mira, created: new Date(now - DAY).toISOString(), edited: false },
        text: markdown("Can it take `59.33, 18.07` as well? That is what my phone copies."),
      },
      {
        ...{ id: 2, author: me, created: new Date(now - DAY / 4).toISOString(), edited: true },
        text: markdown("Yes, that is the first one I did."),
      },
    ],
    branches: ["paste-coordinates"],
    pulls: [
      {
        ...{ id: 221, repositoryId: "501", repository: "atlas", project: "example-labs", status: "active" },
        ...{ title: "Search: go to pasted coordinates", head: "a".repeat(40), approvals: 1, reviewers: 2 },
        url: `${URL}/pull/221`,
      },
    ],
    morePulls: 0,
    goes: [
      { name: "Backlog", category: "proposed" },
      { name: "Todo", category: "proposed" },
      { name: "In progress", category: "inProgress" },
      { name: "In review", category: "resolved" },
      { name: "Done", category: "finished" },
      { name: "Not planned", category: "finished", removes: true },
      {
        ...{ name: "Duplicate", category: "finished" },
        asks: [{ field: "GitHub.DuplicateOf", name: "Duplicate of", values: [] }],
      },
    ],
    ...{ people: [me, tove], gives: ["assigned", "sprint"] },
    ...{ attachments: [], failed: null, url: `${URL}/issues/187` },
  }) satisfies IssueDetails;

/** What Claude suggests under it (board GH-sub-issues). */
export const SUB_ISSUES: TaskSuggestion = {
  tasks: [
    {
      ...{ title: "Take a comma as the decimal sign", hours: null },
      text: "People here write 59,33 when they copy a place. Read it as 59.33 when the text has two numbers.",
    },
    { title: "Take coordinates with N, S, E and W", hours: null, text: "Read 59.33 N, 18.07 E as well." },
    { title: "Keep pasted places in the recent list", hours: null, text: "Show them there as any other place." },
  ],
  ...{ like: [], discussion: true },
};
export const CAN_GET_ONE: Teammate[] = [me, tove, mira, { id: "jonas", name: "Jonas B." }];
/** The milestones it can be in. */
export const MILESTONES: SprintChoice[] = ["v2.4", "v2.5", "v3.0"].map((name) => ({
  ...{ kind: "milestone", name, path: `atlas\\${name}` },
}));
