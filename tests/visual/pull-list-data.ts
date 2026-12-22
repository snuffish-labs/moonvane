// The PL-* boards' pull requests: five to review, three of yours that need you, one to merge, six that wait for
// others and two drafts. All made up.

import type { InboxPull, Reviewer, Vote } from "@moonvane/azure-devops/protocol";

const PEOPLE = {
  me: "You",
  anna: "Anna L.",
  jonas: "Jonas B.",
  sara: "Sara K.",
  mikael: "Mikael R.",
  elif: "Elif D.",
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
  over?: Partial<InboxPull>;
};

const ROWS: Row[] = [
  {
    id: 1466,
    title: "Order history: load more orders as you scroll",
    by: "mikael",
    repository: "shop-web",
    source: "mr/order-scroll",
    group: "updated",
    votes: { elif: 10, me: -5 },
    age: 2 * DAY,
  },
  {
    id: 1482,
    title: "Checkout: retry failed card payments",
    by: "anna",
    repository: "shop-api",
    source: "feature/retry-cards",
    group: "waiting",
    votes: { jonas: 5, me: 0 },
    age: 2 * HOUR,
  },
  {
    id: 1471,
    title: "Ledger: read model for payouts per merchant and month",
    by: "anna",
    repository: "shop-api",
    source: "al/payout-read-model",
    group: "waiting",
    votes: { me: 0, sara: 0 },
    age: 7 * DAY,
  },
  {
    id: 1474,
    title: "Ledger: export payouts as CSV with the same headers as today",
    by: "anna",
    repository: "shop-api",
    source: "al/payout-csv",
    group: "waiting",
    votes: { me: 0, sara: 0 },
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
    over: { toWorkThrough: 3 },
  },
  {
    id: 1477,
    title: "Receipt email: show VAT per line",
    by: "me",
    repository: "shop-api",
    source: "feature/9047-vat-lines",
    group: "yours",
    votes: { elif: 10, mikael: 10 },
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
    repository: "infra",
    source: "feature/retry-alert",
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
];

/** The pull requests of the PL-* boards, as a sync at `now` hands them over. */
export const pullList = (now: number): InboxPull[] =>
  ROWS.map(({ id, title, by, repository, source, group, votes, age, build = "passed", over }) => ({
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
    stats: { files: 7, added: 140, removed: 61 },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    checks: {
      build,
      policies: { passed: build === "passed" ? 1 : 0, required: 1 },
      list: [{ id: "Build", name: "Build", about: "build", state: build, blocking: true }],
    },
    url: `https://dev.azure.com/contoso/web/_git/${repository}/pullrequest/${id}`,
    me: "me",
    askedAs: group === "yours" ? null : "me",
    group,
    firstRead: null,
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    toWorkThrough: group === "yours" ? 0 : null,
    ...over,
  }));
