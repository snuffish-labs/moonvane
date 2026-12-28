// The sprint of the DevOps mockups (docs/design/devops/mockups.html), as Azure DevOps would send it. All made up.

import type {
  Builds,
  FoundItem,
  FoundWork,
  SprintCategory,
  SprintFound,
  SprintName,
  SprintSize,
  SprintWork,
  StandUp,
  TaskSuggestion,
  Team,
  Teammate,
  TokenRights,
  Work,
  WorkItemRow,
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
      columns: Object.values(STATES).map(({ state, category }) => ({
        name: state,
        done: category === "finished",
        takes: { Task: state },
      })),
      next: {
        Task: {
          "To do": ["Doing"],
          Doing: ["To do", "In review"],
          "In review": ["Doing", "Done"],
          Done: ["In review"],
        },
      },
      items: ROWS.map(([id, type, title, who, tasks]) => ({
        ...work(id, type, title, who, tasks.every(([, , step]) => step === "x") ? "x" : "d", id === 9040 ? 5 : 0),
        epic: null,
        column: null,
        tasks: tasks.map(([name, by, step], i) => work(id * 10 + i, "Task", name, by, step, id === 9040 ? 5 : 0)),
      })),
    },
  };
}

const LONG = " when a customer has several open orders in different currencies and one of them is on hold";
/** What an author wrote with a list and code in it. */
export const RECEIPT = {
  format: "html",
  text: "<h3>What to change</h3><ul><li><b>Page:</b> The receipt from <code>mail/receipt.html</code> in <code>shop-web</code> (also <code>mail/refund.html</code>)</li><li><b>Font:</b> <code>assets/fonts/receipt/receipt-regular-latin-extended.woff2</code></li></ul><p>Prices line up on the right, and the total stands on its own line.</p>",
} as const;

/** Sprint 51 as a real one looks: long names, three middle columns with 4, 17 and 0 tasks, and 25 items without any. */
export function fullSprint(now: number): SprintFound {
  const found = sprint51(now);
  if (!found.sprint) throw new Error("No sprint to fill");
  const { sprint } = found;
  const [first] = sprint.items;
  if (!first) throw new Error("No item to fill the sprint with");
  const longer = <T extends { title: string }>(i: T): T => ({ ...i, title: `${i.title}${LONG}` });
  const steps = [
    ...Array<string>(12).fill("To do"),
    ...Array<string>(4).fill("Doing"),
    ...Array<string>(17).fill("In review"),
    ...Array<string>(14).fill("Done"),
  ];
  const category = { "To do": "proposed", Doing: "inProgress", "In review": "resolved", Done: "finished" } as const;
  const all = sprint.items.flatMap((i) => i.tasks);
  const tasks = steps.map((state, n) => {
    const like = all[n % all.length] ?? first;
    return {
      ...longer(like),
      ...{ id: 90500 + n, state, column: state, category: category[state as keyof typeof category] },
    };
  });
  // Tasks of one item stand two in a row, so a column has many groups.
  const parents = sprint.items.map((i, n) => ({
    ...longer(i),
    column: null,
    tasks: tasks.filter((_, t) => Math.floor(t / 2) % sprint.items.length === n),
  }));
  const bare = Array.from({ length: 25 }, (_, n) => ({
    ...longer(sprint.items[n % sprint.items.length] ?? first),
    ...{ id: 9200 + n, column: null, tasks: [] },
  }));
  const name = "Sprint 51 - Winter release";
  return {
    ...found,
    sprints: found.sprints.map((s) => (s.id === sprint.id ? { ...s, name } : s)),
    sprint: {
      ...sprint,
      name,
      columns: ["To do", "Doing", "In review", "Test", "Done"].map((c) => ({ name: c, done: c === "Done" })),
      items: [...parents, ...bare],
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
export const failedBuild = (now: number, items: number[] = []): Builds => ({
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
        items,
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

/** Boards sprint-board-scrum and sprint-board-custom: the same sprint with the columns of another process. */
export function withColumns(found: SprintFound, names: Record<Step, string>, extra: string[] = []): SprintFound {
  if (!found.sprint) throw new Error("No sprint to give other columns");
  const renamed = new Map(Object.entries(STATES).map(([step, { state }]) => [state, names[step as Step]]));
  const all = [...new Set([names.t, names.d, ...extra, names.r, names.x])];
  return {
    ...found,
    sprint: {
      ...found.sprint,
      columns: all.map((name) => ({ name, done: name === names.x })),
      items: found.sprint.items.map((i) => ({
        ...i,
        tasks: i.tasks.map((t) => ({
          ...t,
          state: renamed.get(t.state) ?? t.state,
          column: renamed.get(t.state) ?? null,
        })),
      })),
    },
  };
}

type Other = [id: number, type: "User Story" | "Bug", title: string, who: Person | null, category: SprintCategory];
/** Another sprint of the team, with items that have no tasks here. */
function other(now: number, id: string, rows: Other[], missing: Record<number, "tasks" | "criteria"> = {}) {
  const found = sprint51(now);
  const name = found.sprints.find((s) => s.id === id);
  if (!name) throw new Error(`No sprint ${id}`);
  const states = { proposed: "New", inProgress: "Active", resolved: "In review", finished: "Closed" };
  return {
    ...found,
    sprint: {
      ...name,
      days: { gone: name.when === "past" ? 10 : 0, all: 10 },
      stillBefore: new Date(now - 3 * DAY).toISOString().slice(0, 10),
      columns: [],
      items: rows.map(([number, type, title, who, category]) => ({
        ...{ id: number, type, title, state: states[category], category, blocked: false, column: null },
        assigned: who && { name: PEOPLE[who], me: who === "SN" },
        changed: new Date(now - 5 * DAY).toISOString(),
        url: `https://dev.azure.com/shop/shop/_workitems/edit/${number}`,
        epic: null,
        tasks: [],
        ...(name.when === "coming" && { missing: missing[number] ?? null }),
      })),
    },
  } satisfies SprintFound;
}

/** Board sprint-previous. */
export const sprint50 = (now: number) =>
  other(now, "s50", [
    [8921, "User Story", "Pick a delivery day at checkout", "ED", "finished"],
    [8934, "User Story", "Payment pending, from checkout to support", "SN", "inProgress"],
    [8940, "Bug", "Discount is taken twice on returned orders", "JB", "finished"],
    [8902, "User Story", "Payouts in the ledger", "AL", "finished"],
    [8977, "User Story", "Refund part of an order from the admin", "MR", "inProgress"],
  ]);

/** Boards sprint-next and item-split. */
export const sprint52 = (now: number) =>
  other(
    now,
    "s52",
    [
      [9063, "User Story", "Pay with a gift card and a card in the same order", null, "proposed"],
      [9056, "User Story", "Merchants choose which currencies they show", null, "proposed"],
      [9060, "User Story", "Tell the customer when a saved card is about to expire", "JB", "proposed"],
      [
        9058,
        "Bug",
        "Two receipts are sent when the payment page is reloaded at exactly the wrong moment",
        "MR",
        "proposed",
      ],
      [9049, "User Story", "Export refunds for accounting", "AL", "proposed"],
    ],
    { 9063: "tasks", 9056: "criteria" },
  );

/** Board item-split. */
export const SPLIT: TaskSuggestion = {
  tasks: [
    { title: "Read the gift card’s balance at checkout", hours: 3 },
    { title: "Take the gift card first, then the rest from the card", hours: 6 },
    { title: "Give both back when the order is refunded", hours: 5 },
    { title: "Show both payments on the receipt", hours: 2 },
    { title: "Test: the card is declined after the gift card is used", hours: 3 },
    { title: "Tell support how a split refund looks", hours: 1 },
  ],
  like: [9012],
};
export const TEAMMATES: Teammate[] = Object.entries(PEOPLE).map(([id, name]) => ({ id, name }));

const mine =
  (id: number, type: string, title: string, days: number, over: Partial<WorkItemRow> = {}) =>
  (now: number): WorkItemRow => ({
    ...{ organization: "shop", project: "Payments", id, type, title, state: "Active", category: "inProgress" },
    sprint: "Payments\\Sprint 51",
    changed: new Date(now - days * DAY).toISOString(),
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    ...over,
  });
const TODO = { state: "To do", category: "proposed" } as const;
const MINE = [
  mine(9012, "User Story", "Retry declined card payments before the order is cancelled", 0),
  mine(9052, "Bug", "Refund webhook writes the first six digits of the card to the log", 0),
  mine(9106, "Task", "Stop retrying when the order is cancelled", 0, { state: "Doing" }),
  mine(9108, "Task", "Email the customer when the last retry fails", 3, TODO),
  mine(9163, "Task", "Test that fails when a log line holds card digits", 4, TODO),
  mine(9170, "Task", "Text for the support guide", 2, { state: "In review", category: "resolved" }),
  mine(8412, "Task", "Replace the old currency list", 47, { sprint: "Payments\\Sprint 46" }),
  mine(8377, "Task", "Try the bank’s new sandbox", 63, { sprint: "Payments\\Sprint 44" }),
];
/** Boards my-work, my-untouched, my-build-failed and stand-up. */
export const myWork = (now: number): Extract<Work, { state: "synced" }> => ({
  ...{ state: "synced", at: new Date(now - 60_000).toISOString(), failures: [], error: null },
  ...{ signInRefused: false, offline: false, next: null },
  items: MINE.map((item) => item(now)),
});

/** My work as a real one looks: long titles and a long name for the sprint. */
export const fullWork = (now: number): Extract<Work, { state: "synced" }> => {
  const work = myWork(now);
  return {
    ...work,
    items: work.items.map((i) => ({ ...i, title: `${i.title}${LONG}`, sprint: `${i.sprint} - Winter release` })),
  };
};

/** Board stand-up. */
export const standUp = (now: number): StandUp => ({
  since: new Date(now - 3 * DAY).toISOString(),
  text: {
    did: "Finished the worker that charges a card again, and opened !1493. Masked card data on the refund webhook’s normal path.",
    next: "Stop retries when an order is cancelled (Claude is on it), then the email for the last failed try. Fix the build on the card data bug.",
    inTheWay: "Nothing.",
  },
  gaps: [],
});

type Found = [
  id: number,
  type: "User Story" | "Bug",
  title: string,
  epic: string | null,
  who: Person | null,
  state: string,
  sprint: number | null,
  days: number,
];
const FOUND: Found[] = [
  [9063, "User Story", "Pay with a gift card and a card in the same order", "Fewer lost orders", "AL", "New", null, 0],
  [9062, "Bug", "Order list jumps to the top after a refund", "Refunds without support", "ED", "New", null, 0],
  [9061, "User Story", "Search is slow for merchants with more than 100,000 orders", null, null, "New", null, 1],
  [
    9060,
    "User Story",
    "Tell the customer when a saved card is about to expire",
    "Fewer lost orders",
    "JB",
    "Ready",
    52,
    1,
  ],
  [9056, "User Story", "Merchants choose which currencies they show", "Sell in more countries", null, "New", null, 3],
  [
    9052,
    "Bug",
    "Refund webhook writes the first six digits of the card to the log",
    "Card data stays safe",
    "SN",
    "Active",
    51,
    0,
  ],
  [9049, "User Story", "Export refunds for accounting", "Refunds without support", "AL", "Ready", 52, 4],
  [
    9040,
    "User Story",
    "Move the monthly payout report to the new ledger",
    "Accounting trusts our numbers",
    "AL",
    "Active",
    51,
    0,
  ],
  [
    9012,
    "User Story",
    "Retry declined card payments before the order is cancelled",
    "Fewer lost orders",
    "SN",
    "Active",
    51,
    0,
  ],
];
/** Boards all-items, all-items-found and all-items-no-match. */
export const foundWork = (now: number): FoundWork => ({
  ...{ team, total: 214, old: 31, rest: [] },
  items: FOUND.map(([id, type, title, epic, who, state, sprint, days]): FoundItem => {
    const at = new Date(now - days * DAY).toISOString();
    return {
      ...{ organization: "shop", project: "shop", id, type, title, state, created: at, changed: at },
      category: state === "Active" ? "inProgress" : "proposed",
      assigned: who && { name: PEOPLE[who], ...(who === "SN" && { you: true as const }) },
      sprint: sprint ? `shop\\Sprint ${sprint}` : "shop",
      parent: epic === null ? null : { id: 8800, title: epic },
      url: `https://dev.azure.com/shop/shop/_workitems/edit/${id}`,
    };
  }),
});
