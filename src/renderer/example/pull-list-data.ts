// The PL-* boards' pull requests: five to review, three of yours that need you, one to merge, six that wait for
// others, five dependency updates and two drafts. All made up.

import type { InboxPull, Reviewer, Step, Vote } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";

const PEOPLE = {
  me: "You",
  anna: "Anna L.",
  jonas: "Jonas B.",
  sara: "Sara K.",
  mikael: "Mikael R.",
  elif: "Elif D.",
  bot: "Renovate",
} as const;
type Person = keyof typeof PEOPLE;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const voted = (votes: Partial<Record<Person, Vote>>): Reviewer[] =>
  Object.entries(votes).map(([id, vote]) => ({ id, name: PEOPLE[id as Person], vote, required: false }));

type Row = {
  id: number;
  title: string;
  by: Person;
  repository: string;
  source: string;
  group: InboxPull["group"];
  votes: Partial<Record<Person, Vote>>;
  /** Milliseconds since it was opened. */
  age: number;
  build?: "passed" | "failed" | "running";
  /** What the author wrote, and the work item it links. */
  about?: { description: string; item?: { id: number; title: string } };
  /** Claude's first read of a teammate's: what it does, how long a review takes, and the file to start with. */
  read?: {
    lead: string;
    minutes: number;
    first: { path: string; why: string };
    /** Likely bugs, or else questions, in words; the first shows in the open row. */
    bugs?: string[];
    asks?: string[];
    /** Its walkthrough, in place of a step for each of the above. */
    steps?: Step[];
  };
  /** Files, lines added and lines removed. */
  stats?: [files: number, added: number, removed: number];
  over?: Partial<InboxPull>;
};

const step = (title: string, path: string, from: number, to: number): Step => ({
  ...{ title, text: "", path, from, to },
  ...{ notes: [], remark: null },
});

/** The lines the first pull request's steps are about. */
export const orderDiffs: FileDiff[] = [
  added("OrderList.tsx", [
    [
      41,
      [
        "const last = useInView(lastRow)",
        "useEffect(() => {",
        "  if (last && !loading && next) loadPage(next)",
        "}, [last, loading, next])",
      ],
    ],
  ]),
  added("orderPages.ts", [
    [12, ["const kept = pages.get(customer.id)", "if (kept) return kept"]],
    [27, ["const res = await fetch(url)", "if (!res.ok) return { orders: [], next: null }"]],
  ]),
];

function added(path: string, hunks: [at: number, lines: string[]][]): FileDiff {
  return {
    ...{ path, status: "modified", binary: false, removed: 0, blob: null },
    added: hunks.reduce((sum, [, lines]) => sum + lines.length, 0),
    hunks: hunks.map(([at, lines]) => ({
      ...{ oldStart: at, oldLines: 0, newStart: at, newLines: lines.length, section: "" },
      lines: lines.map((text, i) => ({ kind: "add", new: at + i, text })),
    })),
  };
}

const ROWS: Row[] = [
  {
    id: 1466,
    title: "Order history: load more orders as you scroll",
    by: "mikael",
    repository: "shop-web",
    source: "mr/order-scroll",
    group: "updated",
    votes: { elif: 10, me: -5 },
    read: {
      lead: "The order history loads 20 orders at a time as you scroll, instead of every order at once.",
      minutes: 6,
      first: { path: "OrderList.tsx", why: "It decides when the next page loads." },
      steps: [
        step("The next page loads when the last order comes into view", "OrderList.tsx", 41, 44),
        step("Going back keeps the orders and your place in the list", "orderPages.ts", 12, 13),
        {
          ...step("A page that fails to load stops the list without a word", "orderPages.ts", 27, 28),
          remark: { kind: "ask", text: "a failed page looks like the end of the list." },
        },
      ],
    },
    about: { description: "", item: { id: 9033, title: "Order history is slow for shops with many orders" } },
    age: 2 * DAY,
    over: {
      comments: {
        open: 1,
        yours: {
          answered: 3,
          all: 4,
          unanswered: "What does the customer see when the next page fails to load?",
        },
      },
    },
  },
  {
    id: 1482,
    title: "Checkout: retry failed card payments",
    by: "anna",
    repository: "shop-api",
    source: "feature/retry-cards",
    group: "waiting",
    votes: { jonas: 5, me: 0 },
    read: {
      lead: "Cards declined for a temporary reason are tried again before the order is cancelled.",
      minutes: 28,
      first: { path: "PaymentRetryWorker.ts", why: "It charges the card." },
      bugs: ["a paid order can be charged twice.", "a cancelled order stays in the queue."],
    },
    about: { description: "", item: { id: 9012, title: "Retry declined card payments" } },
    stats: [21, 412, 38],
    age: 2 * HOUR,
    over: { viewed: { seen: 6, files: 21 }, comments: { open: 1, yours: { answered: 0, all: 0 } } },
  },
  {
    id: 1471,
    title: "Ledger: read model for payouts per merchant and month",
    by: "anna",
    repository: "shop-api",
    source: "al/payout-read-model",
    group: "waiting",
    votes: { me: 0, sara: 0 },
    read: {
      lead: "Keeps one row per merchant and month, so the payout page reads it in one query.",
      minutes: 22,
      first: { path: "PayoutReadModel.cs", why: "Everything else reads from it." },
      asks: ["what fills the months before this ships?"],
    },
    stats: [14, 268, 12],
    age: 7 * DAY,
  },
  {
    id: 1474,
    title: "Ledger: export payouts as CSV with the same headers as today",
    by: "anna",
    repository: "shop-api",
    source: "al/payout-csv",
    over: { target: "al/payout-read-model" },
    group: "waiting",
    votes: { me: 0, sara: 0 },
    read: {
      lead: "Exports the payouts of a month as CSV.",
      minutes: 9,
      first: { path: "PayoutCsv.cs", why: "It writes the headers." },
    },
    stats: [4, 96, 4],
    age: 6 * DAY,
  },
  {
    id: 1475,
    title: "Webhooks: accept both the old and the new secret",
    by: "sara",
    repository: "shop-api",
    source: "sk/two-secrets",
    group: "waiting",
    votes: { jonas: 0, elif: 0 },
    read: {
      lead: "Accepts webhooks signed with either secret while they are rotated.",
      minutes: 12,
      first: { path: "WebhookSignature.cs", why: "It picks the secret." },
      bugs: ["the old secret never stops working."],
    },
    stats: [6, 121, 30],
    age: DAY,
    over: { askedAs: "shop-team" },
  },
  {
    id: 1459,
    title: "Checkout: keep the cart when the session expires",
    by: "me",
    repository: "shop-web",
    source: "feature/keep-cart",
    group: "yours",
    votes: { anna: 10, jonas: 10 },
    about: {
      description: "A customer whose session expires gets their cart back after signing in again.",
      item: { id: 9018, title: "Customers lose their cart overnight" },
    },
    age: 5 * DAY,
    over: { conflicts: true },
  },
  {
    id: 1468,
    title: "Refunds: mask card data before anything is logged",
    by: "me",
    repository: "shop-api",
    source: "bug/9052-mask-cards",
    group: "yours",
    votes: { sara: 10, mikael: 0 },
    age: DAY,
    build: "failed",
  },
  {
    id: 1484,
    title: "Account header: split layout",
    by: "me",
    repository: "shop-web",
    source: "claude/account-header",
    group: "yours",
    votes: { anna: -5, jonas: 0 },
    age: DAY,
    over: { toWorkThrough: 3, comments: { open: 3, yours: { answered: 0, all: 0 } } },
  },
  {
    id: 1477,
    title: "Receipt email: show VAT per line",
    by: "me",
    repository: "shop-api",
    source: "feature/9047-vat-lines",
    group: "yours",
    votes: { sara: 10, mikael: 10 },
    about: {
      description: "The receipt email shows VAT for each line, not only the total.",
      item: { id: 9047, title: "Show VAT per line on receipts" },
    },
    age: 3 * DAY,
  },
  {
    id: 1480,
    title: "Retries: settings for how long and how often to try",
    by: "me",
    repository: "shop-api",
    source: "feature/retry-settings",
    group: "yours",
    votes: { sara: 0, jonas: 0 },
    age: 3 * DAY,
  },
  {
    id: 1463,
    title: "Alert on-call when the retry queue stands still",
    by: "me",
    repository: "shop-api",
    source: "feature/retry-alert",
    over: { target: "feature/retry-settings" },
    group: "yours",
    votes: { sara: 0, jonas: 0 },
    age: 3 * DAY,
    build: "running",
  },
  {
    id: 1456,
    title:
      "Admin payments table: share the width that is left between the amount columns when a merchant has four currencies or more",
    by: "me",
    repository: "admin",
    source: "bug/9020-amount-columns-share-width-at-1280",
    group: "yours",
    votes: { elif: 0, sara: 0 },
    age: 4 * DAY,
  },
  {
    id: 1479,
    title: "Settings API: paginate the user list",
    by: "jonas",
    repository: "platform-api",
    source: "jb/paginate",
    group: "waiting",
    votes: { me: 0, sara: 0 },
    age: 5 * HOUR,
    build: "failed",
  },
  {
    id: 1460,
    title: "Search: match part of an order number",
    by: "elif",
    repository: "shop-web",
    source: "ed/order-search",
    group: "reviewed",
    votes: { me: -5, anna: 0 },
    age: 4 * DAY,
    over: {
      comments: {
        open: 2,
        yours: { answered: 0, all: 2, unanswered: "Does this find an order by its last digits too?" },
      },
    },
  },
  {
    id: 1448,
    title: "Upgrade Node to 22 in every pipeline",
    by: "sara",
    repository: "infra",
    source: "chore/node22",
    group: "reviewed",
    votes: { me: 10, jonas: 0 },
    age: 6 * DAY,
  },
  {
    id: 1485,
    title: "Saved cards: remove a card",
    by: "me",
    repository: "shop-web",
    source: "feature/remove-card",
    group: "yours",
    votes: {},
    age: HOUR,
    build: "running",
    over: { draft: true },
  },
  {
    id: 1451,
    title: "Runbook for rotating a secret",
    by: "me",
    repository: "docs",
    source: "docs/rotate-secret",
    group: "yours",
    votes: {},
    age: 12 * DAY,
    over: { draft: true },
  },
  ...(
    [
      ["vite", "7.4", "shop-web"],
      ["zod", "4.3", "shop-api"],
      ["postcss", "8.6", "admin"],
      ["pg", "8.18", "shop-api"],
      ["sharp", "0.36", "shop-web"],
    ] as const
  ).map(
    ([name, version, repository], i): Row => ({
      id: 1486 + i,
      title: `Update ${name} to ${version}`,
      by: "bot",
      repository,
      source: `renovate/${name}`,
      group: "waiting",
      votes: { me: 0 },
      age: DAY,
      ...(name === "sharp" ? { build: "failed" as const } : {}),
    }),
  ),
];

/** The same list while Claude reads the first of them (board PL-reading), with the others in line. */
export const readingList = (now: number): InboxPull[] =>
  pullList(now)
    .filter((p) => p.id !== 1466)
    .map(({ viewed: _, ...p }) => ({
      ...p,
      ...(p.id === 1482
        ? {
            about: {
              ...p.about,
              description: "Cards declined for a temporary reason are tried again before the order is cancelled.",
              workItems: "error" in p.about ? [] : p.about.workItems,
              titlesError: null,
            },
          }
        : {}),
      firstRead: p.firstRead && { state: p.id === 1482 ? ("reading" as const) : ("queued" as const) },
    }));

/** The same list once the first is read and Claude reads the second (board PL-reading-second). */
export const readingSecondList = (now: number): InboxPull[] => {
  const read = pullList(now).find((p) => p.id === 1482)?.firstRead ?? null;
  return readingList(now).map((p) => {
    if (p.id === 1482) return { ...p, firstRead: read };
    return p.id === 1471 ? { ...p, firstRead: { state: "reading" } } : p;
  });
};

/** The pull requests of the PL-* boards, as a sync at `now` hands them over. */
export const pullList = (now: number): InboxPull[] =>
  ROWS.map(
    ({
      id,
      title,
      by,
      repository,
      source,
      group,
      votes,
      age,
      build = "passed",
      about,
      read,
      stats = [7, 140, 61],
      over,
    }) => ({
      organization: "contoso",
      project: "web",
      projectId: "p-web",
      repository,
      repositoryId: `r-${repository}`,
      id,
      title,
      author: { id: by, name: PEOPLE[by] },
      created: new Date(now - age - 60_000).toISOString(),
      draft: false,
      source,
      target: "main",
      head: "abc123",
      conflicts: false,
      reviewers: voted(votes),
      stats: { files: stats[0], added: stats[1], removed: stats[2] },
      tags: [],
      about: { description: about?.description ?? "", workItems: about?.item ? [about.item] : [], titlesError: null },
      checks: {
        build,
        policies: { passed: build === "passed" ? 1 : 0, required: 1 },
        list: [{ id: "Build", name: "Build", about: "build", state: build, blocking: true }],
      },
      url: `https://dev.azure.com/contoso/web/_git/${repository}/pullrequest/${id}`,
      me: "me",
      askedAs: group === "yours" ? null : "me",
      group,
      firstRead: read
        ? {
            state: "read",
            read: {
              summary: read.lead,
              order: [read.first],
              comments: [],
              signals: { minutes: read.minutes, likelyBugs: read.bugs?.length ?? 0, testsAdded: true },
              chapters: null,
              walk: {
                lead: read.lead,
                steps:
                  read.steps ??
                  [
                    ...(read.bugs ?? []).map((text) => ({ kind: "bug" as const, text })),
                    ...(read.asks ?? []).map((text) => ({ kind: "ask" as const, text })),
                    null,
                  ].map((remark) => ({ ...step("What changes", read.first.path, 1, 1), remark })),
              },
            },
          }
        : null,
      comments: { open: 0, yours: { answered: 0, all: 0 } },
      toWorkThrough: group === "yours" ? 0 : null,
      ...over,
    }),
  );

/** Board PL-four: a list this short has all its rows out. */
export const fourPulls = (now: number): InboxPull[] =>
  pullList(now).filter((p) => [1466, 1459, 1477, 1480].includes(p.id));

/** Board PL-missing: a pull request nothing could be found out about, among the others. */
export function missingList(now: number): InboxPull[] {
  const pulls = pullList(now).filter((p) => p.id !== 1466);
  const like = pulls.find((p) => p.id === 1479);
  if (!like) throw new Error("No pull request of Jonas's to take the rest from");
  return [
    ...pulls,
    {
      ...like,
      id: 1495,
      title: "Import prices from the old system without stopping the nightly job",
      source: "jb/import-prices-from-the-old-system-without-stopping-the-nightly-job",
      group: "waiting",
      created: new Date(now - 2 * DAY - 60_000).toISOString(),
      reviewers: voted({ me: 0 }),
      stats: { error: "Azure DevOps answered 503 Service Unavailable" },
      checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
      firstRead: { state: "failed", error: "the clone took too long." },
    },
  ];
}
