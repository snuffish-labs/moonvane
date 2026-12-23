// The sprint of the DevOps mockups (docs/design/devops/mockups.html), as Azure DevOps would send it. All made up.

import type {
  Builds,
  SprintCategory,
  SprintFound,
  SprintName,
  SprintSize,
  SprintWork,
  Team,
  TokenRights,
} from "@moonvane/azure-devops/protocol";

const DAY = 24 * 3_600_000;
const PEOPLE = {
  SN: "Sam Nord",
  AL: "Anna Lind",
  JB: "Jonas Berg",
  MR: "Mikael Roos",
  ED: "Elif Demir",
  SK: "Sara Kall",
} as const;
type Person = keyof typeof PEOPLE;
type Step = "t" | "d" | "r" | "x";

const STATES: Record<Step, { state: string; category: SprintCategory }> = {
  t: { state: "To do", category: "proposed" },
  d: { state: "Doing", category: "inProgress" },
  r: { state: "In review", category: "resolved" },
  x: { state: "Done", category: "finished" },
};

type Row = [id: number, type: "User Story" | "Bug", title: string, who: Person, tasks: [string, Person, Step][]];

const ROWS: Row[] = [
  [
    9040,
    "User Story",
    "Move the monthly payout report to the new ledger",
    "AL",
    [
      ["Map the old report’s columns to ledger entries", "AL", "x"],
      ["Read model for payouts per merchant and month", "AL", "d"],
      ["Currency rounding that matches the old report to the cent", "AL", "t"],
      ["Export as CSV with the same headers as today", "AL", "t"],
      ["Compare twelve months of old and new reports", "AL", "t"],
      ["Switch finance over, with a way back", "AL", "t"],
      ["Tell finance what changes and when", "AL", "t"],
      ["Run the report at night instead of on request", "JB", "t"],
    ],
  ],
  [
    9047,
    "User Story",
    "Show VAT per line on the receipt email",
    "MR",
    [
      ["Round once per order and share what is left over", "MR", "x"],
      ["New receipt layout with a VAT column", "MR", "d"],
      ["Swedish, Finnish and German texts", "MR", "t"],
      ["Test in the six most used mail apps", "MR", "t"],
      ["Refund receipts show VAT too", "MR", "t"],
      ["Accounting checks ten real receipts", "AL", "t"],
    ],
  ],
  [
    9012,
    "User Story",
    "Retry declined card payments before the order is cancelled",
    "SN",
    [
      ["Decide when a declined card is worth trying again", "SN", "x"],
      ["Add the retry queue and its table", "SN", "x"],
      ["Worker that charges the card again when it is due", "SN", "x"],
      ["Stop retrying when the order is cancelled", "SN", "d"],
      ["Email the customer when the last retry fails", "SN", "t"],
      ["Show “payment pending” in checkout", "ED", "x"],
      ["Settings for how long and how often to retry", "JB", "r"],
    ],
  ],
  [
    9020,
    "Bug",
    "Admin payments table overflows at 1280 px when a merchant has four currencies or more",
    "ED",
    [
      ["Reproduce with four and six currencies", "ED", "x"],
      ["Let the amount columns share the width that is left", "ED", "x"],
      ["Keep the first column in place when the table scrolls", "ED", "r"],
      ["Screenshot test at 1280 and 1440", "ED", "t"],
    ],
  ],
  [
    9031,
    "User Story",
    "Saved cards for returning customers",
    "JB",
    [
      ["Ask to save the card at checkout", "ED", "x"],
      ["Store the provider’s card token, never the number", "JB", "x"],
      ["List saved cards on the account page", "ED", "d"],
      ["Remove a saved card", "ED", "t"],
      ["Pay with a saved card", "JB", "d"],
      ["Ask for the security code when the amount is high", "JB", "t"],
      ["Expired cards say so and can be replaced", "ED", "t"],
      ["Text for the privacy page, checked by legal", "MR", "t"],
    ],
  ],
  [
    9001,
    "User Story",
    "Upgrade to Node 22 in every pipeline",
    "SK",
    [
      ["Upgrade the shared build image", "SK", "x"],
      ["Remove the old image", "SK", "x"],
    ],
  ],
];

const sprintName = (n: number, start: string, finish: string, when: SprintName["when"]): SprintName => ({
  ...{ id: `s${n}`, name: `Sprint ${n}`, path: `shop\\Sprint ${n}` },
  ...{ start, finish, when },
});

export const team: Team = { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" };

/** Boards sprint and sprint-picker. */
export function sprint51(now: number): SprintFound {
  const current = sprintName(51, "2027-01-11", "2027-01-22", "current");
  const work = (id: number, type: string, title: string, who: Person, step: Step, days: number): SprintWork => ({
    ...{ id, type, title, ...STATES[step] },
    assigned: { name: PEOPLE[who], me: who === "SN" },
    changed: new Date(now - days * DAY).toISOString(),
    blocked: false,
    column: STATES[step].state,
    url: `https://dev.azure.com/shop/shop/_workitems/edit/${id}`,
  });
  return {
    team,
    sprints: [
      sprintName(48, "2026-11-30", "2026-12-11", "past"),
      sprintName(49, "2026-12-14", "2026-12-25", "past"),
      sprintName(50, "2026-12-28", "2027-01-08", "past"),
      current,
      sprintName(52, "2027-01-25", "2027-02-05", "coming"),
    ],
    sprint: {
      ...current,
      days: { gone: 5, all: 10 },
      stillBefore: new Date(now - 3 * DAY).toISOString().slice(0, 10),
      columns: Object.values(STATES).map(({ state, category }) => ({ name: state, done: category === "finished" })),
      items: ROWS.map(([id, type, title, who, tasks]) => ({
        ...work(id, type, title, who, tasks.every(([, , step]) => step === "x") ? "x" : "d", id === 9040 ? 5 : 0),
        epic: null,
        tasks: tasks.map(([name, by, step], i) => work(id * 10 + i, "Task", name, by, step, id === 9040 ? 5 : 0)),
      })),
    },
  };
}

/** Board connect-missing: a token without Work Items (Read & write), which only reading can tell. */
export const MISSING: TokenRights = { workItems: "missing", teams: "has", builds: "has", code: "has", identity: "has" };

/** What its other sprints hold, by the ids {@link sprint51} gives them. */
export const SIZES: Record<string, SprintSize> = {
  s52: { items: 5, done: 0 },
  s50: { items: 11, done: 9 },
  s49: { items: 8, done: 8 },
};

/** The failed build of boards needs-you-build, my-build-failed and follow-fix. */
export const failedBuild = (now: number): Builds => ({
  state: "synced",
  at: new Date(now).toISOString(),
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
  items: [
    {
      ...{
        organization: "shop",
        project: "Payments",
        repositoryId: "r1",
        repository: "api",
        id: 5,
        pipeline: "refunds",
        items: [],
        pull: 1468,
      },
      branch: "feature/9052-mask-logs",
      commit: "a".repeat(40),
      finished: new Date(now - 30 * 60_000).toISOString(),
      url: "https://dev.azure.com/shop/Payments/_build/results?buildId=5",
      step: {
        name: "npm test",
        log: [
          "$ npm test -- log-scan",
          "✗ no log line holds card digits",
          '  refundWebhook.ts:88  "refund for card 455701…"',
          "41 passed, 1 failed",
          "##[error]Process completed with exit code 1.",
        ].join("\n"),
        cut: true,
        page: "&view=logs",
      },
      cause: {
        state: "read",
        cause: {
          title: "a test found card digits in the log",
          why: "The webhook’s error path logs the whole answer from the card provider. Your mask is only on the normal path.",
        },
      },
    },
  ],
});
