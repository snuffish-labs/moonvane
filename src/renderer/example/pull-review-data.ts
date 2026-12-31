// The pull requests of the review boards (V-PR, PRD-* and F-Author): !1482 of a teammate's, with Claude's first read, its
// pushes and its threads, and !1507 of yours with its comments. All made up.

import type {
  Builds,
  InboxPull,
  PullIteration,
  PullThread,
  PushRead,
  ThreadSuggestion,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { type ApprovalCard, TURN_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { ReviewReport } from "../../shared/findings.js";
import type { ReviewSkills } from "../../shared/review-skills.js";
import { file, line } from "./diff-lines.js";

const now = Date.now();
const HOUR = 3_600_000;

/** The review boards' pull requests: three wait on you, one you reviewed, one yours. */
export function pull(over: Partial<InboxPull> & Pick<InboxPull, "id" | "title" | "group">): InboxPull {
  return {
    organization: "contoso",
    project: "web",
    projectId: "p-web",
    repository: "web-shop",
    repositoryId: "r-web-shop",
    author: { id: "anna", name: "Anna L." },
    created: new Date(now - 2 * HOUR).toISOString(),
    draft: false,
    source: "feature/payment-retry",
    target: "main",
    head: "abc123",
    conflicts: false,
    reviewers: [
      { id: "me", name: "You", vote: 0, required: false },
      { id: "jonas", name: "Jonas B.", vote: 5, required: false },
    ],
    stats: { files: 9, added: 312, removed: 48 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    checks: {
      build: "passed",
      policies: { passed: 2, required: 3 },
      list: [
        { id: "Build", name: "Build", about: "build", state: "passed", blocking: true },
        { id: "Work item linking", name: "Work item linking", about: "other", state: "passed", blocking: true },
        {
          id: "Minimum number of reviewers",
          name: "Minimum number of reviewers",
          about: "votes",
          state: "failed",
          blocking: true,
        },
      ],
    },
    url: `https://dev.azure.com/contoso/web/_git/web-shop/pullrequest/${over.id}`,
    me: "me",
    askedAs: "me",
    firstRead: null,
    toWorkThrough: null,
    ...over,
  };
}

/** Says where the file's lines are in it, which `file` doesn't, so a step knows the diff has them all. */
export const placed = (f: FileDiff): FileDiff => ({
  ...f,
  hunks: f.hunks.map((h) => ({
    ...h,
    oldStart: h.lines.find((l) => l.old)?.old ?? 0,
    oldLines: h.lines.filter((l) => l.old).length,
    newStart: h.lines.find((l) => l.new)?.new ?? 0,
    newLines: h.lines.filter((l) => l.new).length,
  })),
});
/** The V-PR board's pull request: !1482 with Claude's first read, its suggested order and comments. */
export const reviewedPull: InboxPull = pull({
  id: 1482,
  title: "Checkout: retry failed card payments",
  group: "waiting",
  firstRead: {
    state: "read",
    read: {
      summary:
        "Adds a retry queue for declined-but-retryable card payments, with backoff up to 3 tries. Most of the risk is in PaymentRetryWorker.ts: it can charge twice if the webhook arrives during a retry.",
      order: [
        { path: "src/payments/PaymentRetryWorker.ts", why: "The core change. Start here." },
        { path: "src/payments/retryPolicy.ts", why: "Backoff and limits." },
        { path: "src/webhooks/stripe.ts", why: "Where the double charge can happen." },
        { path: "tests/payments/retry.test.ts", why: "Cover the happy path only." },
        { path: "docs/payments.md", why: "Skim." },
      ],
      comments: [
        {
          path: "src/payments/PaymentRetryWorker.ts",
          line: 41,
          text: "If the PSP webhook confirms the first charge while this retry is queued, the retry can charge again. Could the worker check the order status (or use an idempotency key per order) before charging?",
        },
        {
          path: "src/payments/retryPolicy.ts",
          line: 13,
          text: '05 is "do not honour", often used for suspected fraud.',
        },
        { path: "src/payments/PaymentRetryWorker.ts", line: 58, text: "Logs the card BIN at info level. Intended?" },
      ],
      signals: { minutes: 25, likelyBugs: 1, testsAdded: true },
      chapters: null,
      walk: null,
    },
  },
});
/** V-PR's pull request with Claude's chapters. */
export const chapteredPull: InboxPull = {
  ...reviewedPull,
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: ["payments", "needs-qa", "release 4.2"],
  about: {
    description: `Cards declined for a temporary reason are tried again, so the order isn't lost.

- A declined card is tried three more times
- The wait grows between tries
- The customer sees that the payment is pending
- Retries stop when the order is cancelled
- A customer is never charged twice
- Fraud declines are not retried

To test: pay with the test card "declined once" and wait a minute.`,
    workItems: [{ id: 9012, title: "Fewer lost orders when a card is declined" }],
    titlesError: null,
  },
  firstRead:
    reviewedPull.firstRead?.state === "read"
      ? {
          state: "read",
          read: {
            ...reviewedPull.firstRead.read,
            chapters: [
              {
                title: "The retry queue",
                story: "Adds retryPolicy and its limits; nothing calls it yet.",
                note: "",
                paths: ["src/payments/retryPolicy.ts"],
                minutes: 5,
              },
              {
                title: "Payments move to the queue",
                story: "The worker and the webhook switch from charging again to queueing a retry.",
                note: "This is the chapter to read carefully: a webhook that lands mid-retry can charge twice.",
                paths: ["src/payments/PaymentRetryWorker.ts", "src/webhooks/stripe.ts", "tests/payments/retry.test.ts"],
                minutes: 15,
              },
              {
                title: "Docs",
                story: "How retries work, for the team.",
                note: "",
                paths: ["docs/payments.md"],
                minutes: 0,
              },
            ],
            walk: null,
          },
        }
      : null,
};

export const pullDiffs: FileDiff[] = [
  file("src/payments/PaymentRetryWorker.ts", "added", 128, 0, [
    line("context", "  const charge = await psp.charge(order)", 38, 38),
    line("context", "  if (charge.ok) return markPaid(order)", 39, 39),
    line("add", "  if (isRetryable(charge.code)) {", undefined, 40),
    line("add", '    await queue.add("retry", { orderId: order.id })', undefined, 41),
    line("add", "    return markPending(order)", undefined, 42),
    line("add", "  }", undefined, 43),
  ]),
  file("src/payments/retryPolicy.ts", "added", 14, 0),
  file("src/webhooks/stripe.ts", "modified", 22, 6),
  file("tests/payments/retry.test.ts", "added", 61, 0),
  file("docs/payments.md", "modified", 9, 2),
];

/** The RV boards' pull request: what a review skill found is all that is suggested. */
export const foundPull: InboxPull = {
  ...chapteredPull,
  firstRead:
    chapteredPull.firstRead?.state === "read"
      ? { state: "read", read: { ...chapteredPull.firstRead.read, comments: [] } }
      : null,
};

const WORKER = "src/payments/PaymentRetryWorker.ts";
/** What the made-up skill team-review found in it. */
export const teamReview: ReviewReport = {
  by: "team-review",
  commit: foundPull.head ?? "",
  at: new Date(now - 12 * 60_000).toISOString(),
  findings: [
    {
      ...{ path: WORKER, line: 41, severity: "blocking", verified: true },
      title: "The card can be charged twice",
      happens: "The bank confirms the first charge while this retry waits. The worker then charges the card again.",
      proof: "Followed from `stripe.ts:63`, which marks the order paid but leaves the retry in the queue.",
      fix: "Read the order's status before charging, or send one idempotency key per order.",
      text: "If the bank confirms the first charge while this retry waits, the card is charged again. Could the worker read the order's status first?",
    },
    {
      ...{ path: "src/webhooks/stripe.ts", line: 21, severity: "blocking", verified: false },
      title: "Two declines queue two retries",
      happens: "A second decline for the same order adds a second retry to the queue.",
      proof: "Nothing in `onDeclined` looks for a retry that already waits. Whether the bank sends two is only likely.",
      fix: "Name the queued job after the order, so the queue keeps one.",
      text: "Two declines for one order queue two retries. Could the job take the order's id as its own?",
    },
    {
      ...{ path: WORKER, line: 40, severity: "should-fix", verified: true },
      title: "Fraud declines are retried",
      happens: "`isRetryable` lets code 05 through, which many banks use for suspected fraud.",
      proof: "`errorCodes.ts` lists 05 as temporary.",
      fix: "Take 05 out of the temporary codes.",
      text: "`isRetryable` also lets code 05 through, which many banks use for suspected fraud. Should it be retried?",
    },
    {
      ...{ path: "tests/payments/retry.test.ts", line: 1, severity: "should-fix", verified: true },
      title: "No test for an order paid while it waits",
      happens: "The case that charges a card twice could come back unseen.",
      proof: "No test in the file marks an order paid before the worker runs.",
      fix: "Add one that does, and expect no second charge.",
      text: "Could you add a test for an order that is paid while its retry waits?",
    },
    {
      ...{ path: "src/webhooks/stripe.ts", line: 23, severity: "minor", verified: true },
      title: "The log doesn't say which try it is",
      happens: "Three retries of one order write the same line.",
      proof: "`audit.log` gets the order's id and nothing else.",
      fix: "Log the number of the try as well.",
      text: "Could the log line say which try this is?",
    },
    {
      ...{ path: "docs/payments.md", line: 1, severity: "minor", verified: true },
      title: "The page doesn't say when retries stop",
      happens: "A reader can't tell that a cancelled order isn't tried again.",
      proof: "The page describes the waits, and nothing after them.",
      fix: "Add a sentence on what ends the retries.",
      text: "Could the page say when the retries stop?",
    },
  ],
};

/** Two of them as Claude's first read puts them, in its own words. */
const TWINS = [
  {
    ...{ path: WORKER, line: 41 },
    text: "If the charge goes through while the retry waits, does the worker charge the card a second time?",
  },
  { path: WORKER, line: 40, text: "Code 05 is often fraud. Is it meant to be tried again?" },
];
/** The RV-both board's pull request and report: two problems that the first read found too. */
export const foundTwicePull: InboxPull = {
  ...chapteredPull,
  firstRead:
    chapteredPull.firstRead?.state === "read"
      ? { state: "read", read: { ...chapteredPull.firstRead.read, comments: TWINS } }
      : null,
};
export const comparedReview: ReviewReport = {
  ...teamReview,
  twice: { of: "", same: TWINS.map((comment, i) => ({ finding: i * 2, comment })) },
};

/** The PRD-Overview board's pull request: the chaptered one, with Claude's walkthrough of it and the lines it shows. */
export const walkedPull: InboxPull = {
  ...chapteredPull,
  firstRead:
    chapteredPull.firstRead?.state === "read"
      ? {
          state: "read",
          read: {
            ...chapteredPull.firstRead.read,
            walk: {
              lead: "A declined card no longer fails the order. The order waits as pending while the shop tries the card up to three more times.",
              steps: [
                {
                  title: "What used to happen",
                  text: "Checkout charged the card once. Any “no” from the bank became an error, and the customer had to start over. Anna’s work item says about half of those cards work a few minutes later.",
                  path: "src/checkout/chargeOrder.ts",
                  from: 20,
                  to: 21,
                  notes: [],
                  remark: null,
                },
                {
                  title: "A decline can now wait",
                  text: "Some declines are temporary. For those, the order goes in a queue and stays pending. All other declines still fail at once.",
                  path: "src/checkout/chargeOrder.ts",
                  from: 21,
                  to: 26,
                  notes: [
                    { line: 22, text: "Only codes 05, 51 and 91, from errorCodes.ts." },
                    { line: 24, text: "A new status. Other code has to know about it." },
                  ],
                  remark: { kind: "ask", text: "Code 05 is often used for suspected fraud. Should it be retried?" },
                },
                {
                  title: "The policy says when to try again",
                  text: "Three more tries, with longer waits each time. This file is only numbers; the worker reads them.",
                  path: "src/payments/retryPolicy.ts",
                  from: 11,
                  to: 14,
                  notes: [{ line: 13, text: "So the last try is 1 h 11 min after checkout." }],
                  remark: { kind: "ask", text: "Nothing says how old a retry may get if the queue stands still." },
                },
                {
                  title: "The worker tries the card again",
                  text: "The heart of the PR. Every minute it takes the orders that are due and charges each one.",
                  path: "src/payments/PaymentRetryWorker.ts",
                  from: 39,
                  to: 43,
                  notes: [
                    { line: 40, text: "It has the order here, with its status." },
                    { line: 41, text: "But it charges without reading that status." },
                  ],
                  remark: {
                    kind: "bug",
                    text: "If the order was paid or cancelled while it waited, the card is charged anyway.",
                  },
                },
                {
                  title: "The bank can finish the order too",
                  text: "The bank sometimes confirms a charge late, through a webhook. It used to be logged and ignored. Now it marks the order paid.",
                  path: "src/webhooks/stripe.ts",
                  from: 61,
                  to: 64,
                  notes: [{ line: 63, text: "The retry stays in the queue, so step 4 runs again." }],
                  remark: { kind: "bug", text: "The other half of the double charge in step 4." },
                },
                {
                  title: "The customer sees “pending”",
                  text: "Instead of an error, checkout shows a page that says we are still trying and that nothing more is needed.",
                  path: "src/checkout/PaymentPending.tsx",
                  from: 8,
                  to: 10,
                  notes: [],
                  remark: null,
                },
              ],
            },
          },
        }
      : null,
};
export const walkedDiffs: FileDiff[] = [
  file("src/checkout/chargeOrder.ts", "modified", 4, 0, [
    line("context", "const charge = await psp.charge(order)", 20, 20),
    line("context", "if (charge.ok) return orders.markPaid(order)", 21, 21),
    line("add", "if (isRetryable(charge.code)) {", undefined, 22),
    line("add", "  await retryQueue.add(order.id)", undefined, 23),
    line("add", '  return orders.setStatus(order.id, "pending")', undefined, 24),
    line("add", "}", undefined, 25),
    line("context", "throw new PaymentFailed(charge.code)", 22, 26),
  ]),
  file("src/payments/retryPolicy.ts", "added", 4, 0, [
    line("add", "export const policy = {", undefined, 11),
    line("add", "  maxTries: 3,", undefined, 12),
    line("add", "  waits: [minutes(1), minutes(10), hours(1)],", undefined, 13),
    line("add", "}", undefined, 14),
  ]),
  file("src/payments/PaymentRetryWorker.ts", "added", 5, 0, [
    line("add", "for await (const job of retryQueue.due()) {", undefined, 39),
    line("add", "  const order = await orders.get(job.orderId)", undefined, 40),
    line("add", "  const charge = await psp.charge(order)", undefined, 41),
    line("add", "  if (charge.ok) await orders.markPaid(order)", undefined, 42),
    line("add", "  else await again(job, charge.code)", undefined, 43),
  ]),
  file("src/webhooks/stripe.ts", "modified", 1, 1, [
    line("context", 'case "charge.succeeded":', 61, 61),
    line("del", '  log.info("late confirm", event.id)', 62),
    line("add", "  await orders.markPaid(event.orderId)", undefined, 63),
    line("context", "  break", 63, 64),
  ]),
  file("src/checkout/PaymentPending.tsx", "added", 3, 0, [
    line("add", "export function PaymentPending({ order }) {", undefined, 8),
    line("add", '  return <h1>{t("payment.pending")}</h1>', undefined, 9),
    line("add", "}", undefined, 10),
  ]),
  ...pullDiffs.filter((f) => f.path.startsWith("tests/") || f.path.startsWith("docs/")),
].map(placed);

const reviewPull = {
  organization: chapteredPull.organization,
  repositoryId: chapteredPull.repositoryId,
  repository: chapteredPull.repository,
  source: chapteredPull.source,
  id: chapteredPull.id,
  title: chapteredPull.title,
};

/** The review session of the board's pull request, as main lists it. */
export const reviewSession: SessionInfo = {
  id: "9",
  cwd: "/Users/me/Library/Application Support/MoonVane/pull-clones/contoso/r-web-shop-pr-1482",
  state: "running",
  startedAt: now,
  readOnly: true,
  pull: reviewPull,
};

/** The review skills the RV boards' panel lists: the one used last, then the repository's, and one of yours. */
export const reviewSkills: ReviewSkills = {
  folder: "/Users/me/work/web-shop",
  skills: [
    { name: "team-review", description: "The team's rules", yours: false, usedAt: now - 24 * 60 * 60_000 },
    { name: "dependency-review", description: "New and changed packages", yours: false },
    { name: "security-review", description: "Ways in and leaked secrets", yours: true },
  ],
};

/** The session where team-review reads !1482, for four minutes now, and what its host says of it. */
export const skillSession: SessionInfo = {
  id: "7",
  cwd: "/Users/me/work/web-shop",
  title: "team-review !1482",
  state: "running",
  startedAt: now - 4 * 60_000,
  turns: 0,
  skill: { name: "team-review", pull: reviewPull },
};
const readFiles = (id: string, ...paths: string[]): UIMessage["parts"] =>
  paths.flatMap((file_path, i) => [
    {
      ...{ type: "tool-call", id: `${id}-${i}`, name: "Read", state: "input-complete" },
      ...{ arguments: JSON.stringify({ file_path }), input: { file_path } },
    },
    { type: "tool-result", toolCallId: `${id}-${i}`, content: "", state: "complete" },
  ]);
export const skillMessages: UIMessage[] = [
  {
    ...{ id: "s1", role: "user", parts: [{ type: "text", content: "/team-review 1482" }] },
    metadata: { [TURN_FLAG]: { startedAt: now - 4 * 60_000 } },
  },
  {
    id: "s2",
    role: "assistant",
    parts: [
      { type: "text", content: "I read the change and the team's rules for payments first, then the webhook." },
      ...readFiles("change", "src/payments/PaymentRetryWorker.ts", "src/webhooks/stripe.ts"),
      { type: "text", content: "Two findings so far. The first is that the card can be charged twice." },
      ...readFiles("tests", "tests/payments/retry.test.ts"),
    ],
  },
];

/** What team-review asks before it goes on, for a minute now. */
export const skillAsks: ApprovalCard = {
  ...{ id: "ask", kind: "approval", tool: "Bash", detail: "./scripts/check-payments.sh --since main" },
  ...{ rule: "Bash(./scripts/check-payments.sh --since main)", exact: true },
};

/** The PRD-Iterations board's pushes: Anna opened the PR, then pushed three commits. */
export const boardPushes: PullIteration[] = [
  {
    id: 1,
    author: "Anna L.",
    created: new Date(now - 3 * HOUR).toISOString(),
    head: "1f0c2b9d4e",
    commits: [{ id: "6c1d9a07ee", message: "Retry failed card payments" }],
    files: 9,
    paths: [],
    reviewed: true,
  },
  {
    id: 2,
    author: "Anna L.",
    created: new Date(now - 25 * 60_000).toISOString(),
    head: "a3f9c21c4e",
    commits: [
      { id: "a3f9c21aa0", message: "Make the retry base configurable" },
      { id: "7be0d14bb1", message: "Log the Stripe event id on webhooks" },
      { id: "19c4e88cc2", message: "Test that code 51 is retried" },
    ],
    files: 4,
    paths: ["src/payments/retryPolicy.ts", "config/payments.ts", "src/webhooks/stripe.ts", "tests/retry.test.ts"],
    reviewed: false,
  },
];

/** The F-Author board's pull request: !1507, yours, with Jonas waiting for you and Anna yet to vote. */
export const yourPull: InboxPull = pull({
  id: 1507,
  title: "Show retry status on the admin page",
  group: "yours",
  author: { id: "me", name: "Alex L." },
  source: "feature/admin-col",
  reviewers: [
    { id: "jonas", name: "Jonas B.", vote: -5, required: true },
    { id: "anna", name: "Anna L.", vote: 0, required: false },
  ],
  askedAs: null,
});
/** The same with its build failed too, and that build as it was read (board F-Author-checks). */
export const yourFailedPull: InboxPull = {
  ...yourPull,
  head: "4e1b7d2".padEnd(40, "0"),
  checks: {
    build: "failed",
    policies: { passed: 1, required: 3 },
    list: [
      { id: "1", name: "Build", about: "build", state: "failed", blocking: true, build: 7 },
      { id: "2", name: "Minimum number of reviewers", about: "votes", state: "failed", blocking: true },
      { id: "3", name: "Work item linking", about: "other", state: "passed", blocking: true },
    ],
  },
};
export const yourFailedBuilds: Builds = {
  state: "synced",
  at: new Date(now).toISOString(),
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
  items: [
    {
      organization: yourPull.organization,
      project: yourPull.project,
      repositoryId: yourPull.repositoryId,
      repository: yourPull.repository,
      id: 7,
      pipeline: "web-shop",
      branch: yourPull.source,
      pull: yourPull.id,
      items: [],
      commit: "4e1b7d2".padEnd(40, "0"),
      finished: new Date(now - 35 * 60_000).toISOString(),
      url: "https://dev.azure.com/contoso/web/_build/results?buildId=7",
      step: {
        name: "npm test",
        log: [
          "$ npm test",
          "✗ the admin table shows every column",
          "  AdminTable.test.tsx:21  expected 8 columns, got 9",
          "86 passed, 1 failed",
          "##[error]Process completed with exit code 1.",
        ].join("\n"),
        cut: true,
        page: "&view=logs",
      },
      cause: {
        state: "read",
        cause: {
          title: "a test expects 8 columns",
          why: "The admin table has 9 columns now, and a test still expects 8.",
        },
      },
    },
  ],
};
/** The F-Author-iterations board's pushes: you opened !1507 with nine files, then pushed two commits. */
export const yourPushes: PullIteration[] = [
  {
    id: 1,
    author: "Alex L.",
    authorId: "me",
    created: new Date(now - 5 * HOUR).toISOString(),
    head: "2d90c1f".padEnd(40, "0"),
    commits: [{ id: "2d90c1f", message: "Show retry status on the admin page" }],
    files: 9,
    paths: [],
    reviewed: false,
  },
  {
    id: 2,
    author: "Alex L.",
    authorId: "me",
    created: new Date(now - 40 * 60_000).toISOString(),
    head: "4e1b7d2".padEnd(40, "0"),
    commits: [
      { id: "4e1b7d2", message: "Say when the next retry runs" },
      { id: "9c03ab5", message: "Show the retry count in the table" },
    ],
    files: 2,
    paths: ["src/admin/AdminTable.tsx", "src/admin/retryStatus.ts"],
    reviewed: false,
  },
];
/** What the second one changed. */
export const yourPushed: FileDiff[] = [
  file("src/admin/AdminTable.tsx", "modified", 11, 3, [
    line("context", "export function AdminTable({ orders }) {", 10, 10),
    line("add", "  const retries = useRetries(orders)", undefined, 11),
    line("context", "  return (", 11, 12),
  ]),
  file("src/admin/retryStatus.ts", "modified", 7, 1, [
    line("del", 'const status = "retrying"', 30),
    line("add", "const status = nextRetry(order)", undefined, 30),
  ]),
].map(placed);
const yourThread = (id: number, author: string, path: string, line: number | null, text: string) => ({
  id,
  status: "active" as const,
  path,
  line,
  removed: false,
  iteration: null,
  comments: [{ id: 1, author, text, published: new Date(now - (5 - id) * HOUR).toISOString() }],
});
/** The F-Author board's four comments, in its order. */
export const yourThreads = [
  yourThread(1, "Jonas B.", "src/admin/AdminTable.tsx", 48, "Amount gets clipped at 1280px with the new column."),
  yourThread(2, "Anna L.", "src/admin/AdminTable.tsx", 12, "Could the column be hidden for support roles?"),
  yourThread(3, "Jonas B.", "src/admin/retryStatus.ts", 30, "Rename status to retryState?"),
  yourThread(4, "Anna L.", "README.md", null, 'Nit: typo in "recieve".'),
];

const yourNote = (id: number, line: number, text: string): PullThread => {
  const thread = yourThread(id, yourPull.author.name, "src/admin/retryStatus.ts", line, text);
  return { ...thread, comments: thread.comments.map((c) => ({ ...c, authorId: yourPull.author.id })) };
};
/** And the two you wrote on your own changes, which the board has under them. */
export const yourNotes = [
  yourNote(5, 18, "What does this say when the first try is still running?"),
  yourNote(6, 41, "Leave out the seconds here."),
];

/** Claude's read of Anna's second push. */
export const boardPushRead: PushRead = {
  summary:
    "Answers one of the two open threads: the webhook now logs the event id. The retry base is configurable, but config/payments.ts keeps 60 seconds, so Jonas's backoff thread still stands.",
  threads: [
    {
      thread: 3,
      answered: "no",
      note: "Anna made the base configurable, but config/payments.ts still sets retryBaseMs: 60_000, so the backoff is still 1, 2, 4 minutes.",
      reply: "The base is configurable now, but config/payments.ts still sets 60s. Could the default go up?",
    },
  ],
};

/** The PRD-Threads board's threads: two open, two resolved. */
export const boardThreads: PullThread[] = [
  {
    id: 3,
    status: "active",
    path: "src/payments/PaymentRetryWorker.ts",
    line: 42,
    removed: false,
    iteration: null,
    comments: [
      {
        id: 1,
        author: "Jonas B.",
        text: 'Backoff of 1, 2, 4 minutes feels short for "issuer unavailable".',
        published: new Date(now - 40 * 60_000).toISOString(),
      },
      {
        id: 2,
        author: "Anna L.",
        text: "Agreed, will make it configurable.",
        published: new Date(now - 20 * 60_000).toISOString(),
      },
    ],
  },
  {
    id: 4,
    status: "active",
    path: "src/payments/PaymentRetryWorker.ts",
    line: 41,
    removed: false,
    iteration: null,
    comments: [
      {
        id: 1,
        author: "Mira K.",
        text: "Does this run twice if the worker restarts mid-retry?",
        published: new Date(now - HOUR).toISOString(),
      },
    ],
  },
  {
    id: 5,
    status: "fixed",
    path: "src/webhooks/stripe.ts",
    line: 41,
    removed: false,
    iteration: null,
    comments: [
      {
        id: 1,
        author: "Jonas B.",
        text: "Log the event id so we can trace replays.",
        published: new Date(now - 2 * HOUR).toISOString(),
      },
    ],
  },
  {
    id: 6,
    status: "fixed",
    path: null,
    line: null,
    removed: false,
    iteration: null,
    comments: [
      {
        id: 1,
        author: "Mira K.",
        text: "Link the work item in the description.",
        published: new Date(now - 3 * HOUR).toISOString(),
      },
    ],
  },
];

/** Claude's next step for each of them. */
export const yourNextSteps: ThreadSuggestion[] = [
  {
    thread: 1,
    step: "fix",
    why: "Claude can pin Amount and let Retry shrink; 2 tests already show it.",
    reply: "",
  },
  {
    thread: 2,
    step: "answer",
    why: "Support needs the column.",
    reply: "Support needs it, that is the point of #9020. Fine to hide for finance.",
  },
  {
    thread: 3,
    step: "push back",
    why: "status matches the API field.",
    reply: "status matches the API field; renaming means a migration. Keep?",
  },
  { thread: 4, step: "one-line", why: "One-line fix; Claude can do it now.", reply: "" },
];
