// The teammate's pull request that the Tour reviews: the review boards' !1482, with every file it changes to read, and
// all Claude says of it true of those lines. All made up.

import type { Definitions, InboxPull, PullIteration, PullThread, PushRead } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { file, line } from "./diff-lines.js";
import { boardThreads, placed, walkedDiffs, walkedPull } from "./pull-review-data.js";

const [CHARGE, POLICY, WORKER] = [
  "src/checkout/chargeOrder.ts",
  "src/payments/retryPolicy.ts",
  "src/payments/PaymentRetryWorker.ts",
];
const [STRIPE, PENDING] = ["src/webhooks/stripe.ts", "src/checkout/PaymentPending.tsx"];
const [TEST, DOCS] = ["tests/payments/retry.test.ts", "docs/payments.md"];

export const retryDiffs: FileDiff[] = [
  ...walkedDiffs.filter((f) => f.path.startsWith("src/")),
  placed(
    file(TEST, "added", 5, 0, [
      line("add", 'it("tries a declined card again", async () => {', undefined, 1),
      line("add", '  await declineOnce("order-1", "51")', undefined, 2),
      line("add", "  await retryDue()", undefined, 3),
      line("add", '  expect(await statusOf("order-1")).toBe("paid")', undefined, 4),
      line("add", "})", undefined, 5),
    ]),
  ),
  placed(
    file(DOCS, "modified", 2, 1, [
      line("context", "## Declined cards", 30, 30),
      line("del", "The customer has to start over.", 31),
      line("add", "The shop tries the card three more times.", undefined, 31),
      line("add", "The order is pending until then.", undefined, 32),
    ]),
  ),
];

const read = walkedPull.firstRead?.state === "read" ? walkedPull.firstRead.read : null;
if (!read) throw new Error("The review boards' pull request has no first read to go by");

export const retryPull: InboxPull = {
  ...walkedPull,
  stats: { files: retryDiffs.length, added: 24, removed: 2 },
  firstRead: {
    state: "read",
    read: {
      ...read,
      order: [
        { path: WORKER, why: "The core change. Start here." },
        { path: POLICY, why: "How long it waits, and how often it tries." },
        { path: CHARGE, why: "Where a declined card goes in the queue." },
        { path: STRIPE, why: "Where the double charge can happen." },
        { path: TEST, why: "Covers a card that works the second time." },
        { path: PENDING, why: "What the customer sees meanwhile." },
        { path: DOCS, why: "Skim." },
      ],
      comments: [
        {
          path: POLICY,
          line: 13,
          text: "The last try is 1 h 11 min after checkout. Does the shop hold the stock for that long?",
        },
        ...read.comments.filter((c) => c.path === WORKER && c.line === 41),
      ],
      chapters: [
        {
          title: "A decline can wait",
          story: "Checkout puts the order in a queue for the declines that are temporary.",
          note: "Check which codes count as temporary.",
          paths: [CHARGE, POLICY],
          minutes: 6,
        },
        {
          title: "The card is tried again",
          story: "The worker charges the orders that are due, and the webhook can mark them paid.",
          note: "Read this one carefully: a webhook that lands in the middle of a retry can charge twice.",
          paths: [WORKER, STRIPE, TEST],
          minutes: 15,
        },
        {
          title: "What people see",
          story: "The pending page, and how retries work for the team.",
          note: "",
          paths: [PENDING, DOCS],
          minutes: 4,
        },
      ],
    },
  },
};

/** Two open threads and two that are resolved, each on a line of the above or on the whole pull request. */
export const retryThreads: PullThread[] = boardThreads.map((t) => {
  if (t.path === STRIPE) return { ...t, line: 63 };
  if (t.id !== 3) return t;
  const [asks, answer] = t.comments;
  return {
    ...{ ...t, path: POLICY, line: 13, iteration: 1 },
    comments: [...(asks ? [asks] : []), ...(answer ? [{ ...answer, text: "Agreed, I'll make them longer." }] : [])],
  };
});

const MIN = 60_000;
/** Anna opened it, and has pushed once since. */
export const retryPushes: PullIteration[] = [
  {
    ...{ id: 1, author: "Anna L.", created: new Date(Date.now() - 180 * MIN).toISOString(), head: "1f0c2b9d4e" },
    commits: [{ id: "6c1d9a07ee", message: "Retry failed card payments" }],
    ...{ files: 6, paths: [], reviewed: false },
  },
  {
    ...{ id: 2, author: "Anna L.", created: new Date(Date.now() - 25 * MIN).toISOString(), head: retryPull.head ?? "" },
    commits: [
      { id: "a3f9c21aa0", message: "Wait longer between the tries" },
      { id: "19c4e88cc2", message: "Test a card that works the second time" },
    ],
    ...{ files: 2, paths: [POLICY, TEST], reviewed: false },
  },
];
/** What the second push changed. */
export const retryPushed: FileDiff[] = [
  placed(
    file(POLICY, "modified", 1, 1, [
      line("context", "  maxTries: 3,", 12, 12),
      line("del", "  waits: [minutes(1), minutes(2), minutes(4)],", 13),
      line("add", "  waits: [minutes(1), minutes(10), hours(1)],", undefined, 13),
      line("context", "}", 14, 14),
    ]),
  ),
  ...retryDiffs.filter((f) => f.path === TEST),
];
/** What Claude says of that push, for each open thread. */
export const retryPushRead: PushRead = {
  summary: "Answers one of the two open threads: the tries are further apart now. A test covers the second try.",
  threads: [
    {
      ...{ thread: 3, answered: "yes", reply: "" },
      note: "The waits are 1 minute, 10 minutes and 1 hour now, where they were 1, 2 and 4 minutes.",
    },
    {
      ...{ thread: 4, answered: "no", note: "The push doesn't touch the worker." },
      reply: "The push doesn't touch this. What happens to a retry when the worker restarts in the middle of it?",
    },
  ],
};

export const retryDefinitions: Record<string, Definitions> = {
  isRetryable: {
    state: "found",
    files: [
      {
        path: "src/payments/errorCodes.ts",
        lines: [
          "/** The declines a bank takes back by itself, often within the hour. */",
          'const TEMPORARY = ["05", "51", "91"]',
          "",
          "export function isRetryable(code: string): boolean {",
          "  return TEMPORARY.includes(code)",
          "}",
        ],
        at: [4],
      },
    ],
    more: false,
  },
};
