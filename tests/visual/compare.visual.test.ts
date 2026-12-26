import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Inbox, InboxPull, PullIteration } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { Card } from "@moonvane/core/protocol";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WrittenHandoff } from "../../src/main/plans/handoffs.js";
import type { PhaseDone } from "../../src/main/plans/phase-checks.js";
import type { PastPlan } from "../../src/main/plans/plans.js";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import {
  cartFolder,
  cartHello,
  phaseHello as cartPhaseHello,
  emailHello,
  endedHello,
  scrolledHello,
  yoursHello,
} from "../../src/renderer/example/cart.js";
import {
  cloudAsks,
  cloudPull,
  cloudRow,
  csvPushed,
  linterDone,
  pushedAt,
} from "../../src/renderer/example/cloud-data.js";
import {
  allFourDone,
  allFourLanded,
  asksWhichFirst,
  backAfterQuit,
  beforeCoordinator,
  briefedSessions,
  COORDINATE_GOAL,
  clockAt,
  coordinatorStopped,
  decidedAlone,
  decidedQuietly,
  doneAgain,
  endDate,
  folderGone,
  itsNotes,
  itsRules,
  openedAgain,
  passesOn,
  proposesSessions,
  REOPENED_AT,
  sessionAsks,
  sessionReports,
  sessionStopped,
  takenBack,
  takingBack,
  toldUnderWord,
  twoRepositories,
  twoUncommitted,
  windowFull,
  withCoordinator,
} from "../../src/renderer/example/coordinator-data.js";
import {
  fourPulls,
  missingList,
  orderDiffs,
  pullList,
  readingList,
} from "../../src/renderer/example/pull-list-data.js";
import { railData } from "../../src/renderer/example/rail-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { byNext } from "../../src/renderer/pulls/next.js";
import { SURFACE_EVENTS } from "../../src/renderer/session/surface-store.js";
import type { Waiting } from "../../src/shared/cards.js";
import type { PastSession } from "../../src/shared/ipc.js";
import { brokenLabels } from "./labels.js";
import { showSettings } from "./settings-bridge.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/**
 * `npm run compare` (plan MM7, decision 0013): opens the built main window with each board's example data, shoots it
 * at 1440×900 in Mocha and Latte, and writes it beside the board's render (docs/design/boards) to
 * dist/screenshots/compare, which CI uploads with each PR. The Settings boards open Settings the same way. It checks only that the views open without a page error:
 * how close they come to the board is for the PR's author and reviewer to judge.
 */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

const now = Date.now();
const HOUR = 3_600_000;

/** The folders the First board lists under "Folders from your Claude Code history". */
const past: PastSession[] = [
  { title: "kladler", cwd: "/Users/me/Projects/kladler", hours: 24 },
  { title: "visual-companion", cwd: "/Users/me/Projects/visual-companion", hours: 72 },
  { title: "dotfiles", cwd: "/Users/me/dotfiles", hours: 7 * 24 },
].map(({ title, cwd, hours }, i) => ({
  sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a3${i}`,
  title,
  cwd,
  lastModified: now - hours * HOUR,
  gitBranch: "main",
  screens: 0,
  decisions: 0,
  repository: cwd,
}));

/** The V-History board's past sessions, newest first: title, folder, minutes ago and screens shown. */
const historyPast: PastSession[] = [
  ["Docs screenshots", "/Users/me/Projects/visual-companion", 24, 4],
  ["Catppuccin for tmux", "/Users/me/dotfiles", 70, 0],
  ["Electron spike", "/Users/me/Projects/kladler", 26 * 60, 2],
  ["Account header v1–v2", "/Users/me/work/shop-web", 28 * 60, 6],
  ["Hotkey rebinding", "/Users/me/Projects/visual-companion", 4 * 24 * 60, 0],
  ["CLI handoff", "/Users/me/Projects/kladler", 5 * 24 * 60, 1],
].map(([title, cwd, minutes, screens], i) => ({
  sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a4${i}`,
  title: String(title),
  cwd: String(cwd),
  lastModified: now - Number(minutes) * 60_000,
  gitBranch: null,
  screens: Number(screens),
  decisions: 0,
  repository: String(cwd),
}));

/** The C-queue board's sessions, in its sidebar's order. */
const sessions: SessionInfo[] = [
  { title: "Session list layout", cwd: "/Users/me/Projects/kladler" },
  { title: "Fix sheet height", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Account header", cwd: "/Users/me/work/shop-web" },
  { title: "Dock icon states", cwd: "/Users/me/Projects/kladler" },
  // Its done ring: the board's "Done, unseen" row, the nearest a session marked done comes to it.
  { title: "Docs screenshots", cwd: "/Users/me/Projects/visual-companion", done: true as const },
  { title: "Catppuccin for tmux", cwd: "/Users/me/dotfiles" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - HOUR }));

/** The empty-state boards' one quiet session, Account header. */
const quiet: SessionInfo[] = sessions.filter((s) => s.title === "Account header").map((s) => ({ ...s, id: "1" }));

/** The CT boards' panel, drawn from the parts a surface has: what a receipt was, and is. */
const receiptsSurface =
  parseAndValidateSurface(`surface "receipt" title="Receipt, before and after" slot=stage wait=true {
  recommend "after" confidence=high why="The lines add up to what the card was charged." cost="Two lines each give up one öre."
  options layout=columns {
    option "before" title="Before" {
      text "Ethiopia, 250 g: 79.98"
      text "Total: 279.92"
    }
    option "after" title="After" {
      text "Ethiopia, 250 g: 79.97"
      text "Total: 279.90"
    }
  }
}`).surface;
if (!receiptsSurface) throw new Error("The CT boards' surface doesn't parse");
const receipts = {
  type: "chunk",
  chunk: {
    type: "CUSTOM",
    name: SURFACE_EVENTS.OPEN,
    timestamp: now,
    value: {
      id: "receipt",
      rev: 1,
      surface: receiptsSurface,
      summary: extractSurfaceSummary(receiptsSurface),
      data: {},
      asker: { kind: "main" },
      openedAt: now,
    },
  },
};

/** The CT boards' sessions: the one whose chat they draw first. */
const cartSessions: SessionInfo[] = [
  { title: "Cart total rounding", cwd: "/Users/me/work/shop-web" },
  { title: "Fix sheet height", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Search filters", cwd: "/Users/me/work/shop-web" },
  { title: "Docs screenshots", cwd: "/Users/me/Projects/moonvane" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - HOUR }));

/** The I-Phase board's sessions: a plan's phase 2 first. */
const phaseSessions: SessionInfo[] = [
  { title: "Checkout rewrite", cwd: "/Users/me/work/shop-web" },
  { title: "Fix sheet height", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Docs screenshots", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Catppuccin for tmux", cwd: "/Users/me/dotfiles" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - HOUR }));

/** The board's plan: five phases, the first two done, phase 2 this session's. */
const phasePlan = {
  file: "docs/plan.md",
  path: "/Users/me/work/shop-web/docs/plan.md",
  title: "Checkout rewrite",
  phases: ["Map the cart", "Payment service", "Checkout UI", "Receipts", "Clean up"].map((name, i) => ({
    number: i + 1,
    name,
    done: i < 2,
  })),
  current: 2,
  // Phase 1's session wrote the handoff phase 2 started from.
  handoffs: [{ number: 1, file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/1-to-2.md", tokens: 318_000 }],
  error: null,
};

/** Phase 2 ended a minute ago: the board's checks, 212 tests passed and PR 48 open. */
const phaseDone = {
  phase: 2,
  name: "Payment service",
  plan: null,
  file: "plan.md",
  ticked: true,
  tests: { command: "npm test", result: "passed" as const, count: 212, at: now - 60_000 },
  uncommitted: 0,
  pull: { number: 48, url: "https://dev.azure.com/acme/shop/_git/shop-web/pullrequest/48" },
  tokens: 612_000,
};

/** What phase 2's vc says on connecting: the board's chat and a context 61% full, compacting at 80%. */
const phaseHello = {
  type: "hello",
  context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "phase-2",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Do phase 2 of docs/plan.md: the payment service." }] },
    {
      id: "m1",
      role: "assistant",
      parts: [
        {
          type: "text",
          content:
            "Phase 2 is done. The payment service retries with idempotency keys, the Stripe client is behind `PaymentGateway`, and PR 48 is open.",
        },
      ],
    },
  ],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
  // The status bar's session menu: `Opus 5.5 · high · ctx 61%`.
  settings: {
    model: null,
    effort: "high",
    mode: "default",
    models: [{ value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null, efforts: ["high"] }],
  },
  usage: {
    model: "claude-opus-5-5",
    context: { tokens: 612_000, max: 1_000_000, percent: 61.2, autoCompact: 800_000 },
    costUsd: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    turns: 1,
    lastTurnMs: null,
    rateLimits: [],
  },
};

/** What Account header's vc says on connecting, for the V-Menu board: its four models, high effort and Ask. */
const menuHello = {
  ...phaseHello,
  context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
  threadId: "account-header",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Map every place the account page reads user data." }] },
    { id: "m1", role: "assistant", parts: [{ type: "text", content: "Splitting this three ways so it goes faster." }] },
  ],
  settings: {
    model: null,
    effort: "high",
    mode: "default",
    models: [
      {
        value: "default",
        displayName: "Opus 5.5",
        description: "",
        resolvedModel: null,
        efforts: ["low", "medium", "high", "max"],
      },
      {
        value: "fable",
        displayName: "Fable 5.2",
        description: "",
        resolvedModel: null,
        efforts: ["low", "medium", "high", "max"],
      },
      {
        value: "sonnet",
        displayName: "Sonnet 5.5",
        description: "",
        resolvedModel: null,
        efforts: ["low", "medium", "high"],
      },
      { value: "haiku", displayName: "Haiku 5.5", description: "", resolvedModel: null, efforts: [] },
    ],
  },
  usage: { ...phaseHello.usage, context: { tokens: 410_000, max: 1_000_000, percent: 41, autoCompact: 800_000 } },
};

/**
 * The I-Next board: phase 3's session, started 3 minutes ago from phase 2's handoff, with the context near empty, and
 * phase 2's session still open behind the plan's one row.
 */
const nextSessions: SessionInfo[] = [
  ...phaseSessions,
  {
    id: "5",
    title: "Checkout rewrite",
    cwd: "/Users/me/work/shop-web",
    state: "running" as const,
    startedAt: now - 2 * HOUR,
  },
].map((s, i) =>
  i === 0
    ? {
        ...s,
        handoff: {
          file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/2-to-3.md",
          phase: 2,
          tokens: 2100,
          from: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
          at: now - 3 * 60_000,
        },
      }
    : s,
);
const nextHello = {
  ...phaseHello,
  threadId: "phase-3",
  messages: [
    {
      id: "m1",
      role: "assistant",
      parts: [
        {
          type: "text",
          content:
            "I have the handoff and the four files. Starting with the cart summary, then the payment step on `PaymentGateway.confirm()`.",
        },
      ],
    },
  ],
  usage: { ...phaseHello.usage, context: { tokens: 14_000, max: 1_000_000, percent: 1.4, autoCompact: 800_000 } },
};

/** The I-Plan board: phase 3 under way, the first two done and handed off, with the context a fifth full. */
const underWay = {
  ...phasePlan,
  current: 3,
  handoffs: [...phasePlan.handoffs, { number: 2, file: "/Users/me/work/shop-web/docs/2-to-3.md", tokens: 612_000 }],
};
const planHello = {
  ...phaseHello,
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Do phase 3 of docs/plan.md: the checkout UI." }] },
    {
      id: "m1",
      role: "assistant",
      parts: [{ type: "text", content: "The address and payment steps are on one page. Next I add its tests." }],
    },
  ],
  usage: { ...phaseHello.usage, context: { tokens: 197_000, max: 1_000_000, percent: 19.7, autoCompact: 800_000 } },
};

/** The I-Handoff board's handoff, as main writes it from phase 2. */
const handoff: WrittenHandoff = {
  title: "Checkout rewrite",
  from: 2,
  to: 3,
  outline: {
    goal: "Rewrite checkout as three steps (cart, payment, receipt) behind a feature flag, with no change to the order API.",
    done: "Payment service in src/payments/ with retries and idempotency keys. Stripe sits behind PaymentGateway. PR 48.",
    decisions: [
      "Idempotency key is made in the client, so a double click on Pay can't charge twice.",
      "No webhook yet: phase 4 owns receipts and needs it first.",
    ],
    didntWork: ["Mocking Stripe in tests hid a currency bug. Tests now use stripe-mock on port 12111."],
    next: ["Cart summary component", "Payment step on PaymentGateway.confirm()", "Error states from PaymentError.kind"],
    readFirst: ["docs/plan.md", "src/payments/gateway.ts", "src/payments/errors.ts", "src/checkout/flags.ts"],
    questions: ["Should Apple Pay be in phase 3 or wait for phase 5?"],
  },
  checks: {
    branch: "checkout/payments",
    commit: "a41c9e2",
    uncommitted: 0,
    tokens: 612_000,
    tests: phaseDone.tests,
    pull: phaseDone.pull,
  },
  file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/2-to-3.md",
};

/** The I-History board's plan: phases 1 to 3 of five, each in its own past session, phase 3 still at work. */
const planPast: PastSession[] = [
  ["Checkout rewrite", 2],
  ["Checkout rewrite", 4 * 60],
  ["Checkout rewrite", 26 * 60],
].map(([title, minutes], i) => ({
  sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a5${i}`,
  title: String(title),
  cwd: "/Users/me/work/shop-web",
  lastModified: now - Number(minutes) * 60_000,
  gitBranch: "checkout-rewrite",
  screens: 0,
  decisions: 0,
  repository: "/Users/me/work/shop-web",
}));
const pastPlan: PastPlan = {
  file: "docs/plan.md",
  path: "/Users/me/work/shop-web/docs/plan.md",
  cwd: "/Users/me/work/shop-web",
  title: "Checkout rewrite",
  phases: 5,
  ran: [
    {
      number: 1,
      name: "Map the cart",
      session: planPast[2]?.sessionId ?? "",
      tokens: 318_000,
      tokensError: null,
      handoff: {
        file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/1-to-2.md",
        name: "docs/handoffs/checkout-rewrite/1-to-2.md",
        to: 2,
        tokens: 1600,
        outline: handoff.outline,
      },
    },
    {
      number: 2,
      name: "Payment service",
      session: planPast[1]?.sessionId ?? "",
      tokens: 612_000,
      tokensError: null,
      handoff: {
        file: "/Users/me/work/shop-web/docs/handoffs/checkout-rewrite/2-to-3.md",
        name: "docs/handoffs/checkout-rewrite/2-to-3.md",
        to: 3,
        tokens: 2100,
        outline: handoff.outline,
      },
    },
    {
      number: 3,
      name: "Checkout UI",
      session: planPast[0]?.sessionId ?? "",
      tokens: 14_000,
      tokensError: null,
      handoff: null,
    },
  ],
  error: null,
};

/** Opens the review of !1482 on Files, which the review boards show; another one is first in the list. */
async function startReview(page: Page) {
  await page.locator(".kd-pulls-main").getByRole("button", { name: "Checkout: retry failed card payments" }).click();
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("tab", { name: /^Files/ }).click();
}

/** The review boards' pull requests: three wait on you, one you reviewed, one yours. */
function pull(over: Partial<InboxPull> & Pick<InboxPull, "id" | "title" | "group">): InboxPull {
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

const pulls: InboxPull[] = [
  pull({
    id: 1482,
    title: "Checkout: retry failed card payments",
    group: "waiting",
    firstRead: {
      state: "read",
      read: {
        summary:
          "Adds a retry queue for declined-but-retryable card payments, with backoff up to 3 tries. Most of the risk is in PaymentRetryWorker.ts: it can charge twice if the webhook arrives during a retry.",
        order: [],
        comments: [],
        signals: { minutes: 25, likelyBugs: 1, testsAdded: true },
        chapters: null,
        walk: null,
      },
    },
  }),
  pull({
    id: 1479,
    stats: { files: 4, added: 86, removed: 12 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    title: "Settings API: paginate user list",
    group: "waiting",
    author: { id: "jonas", name: "Jonas B." },
    repository: "platform-api",
    source: "jb/paginate",
    created: new Date(now - 5 * HOUR).toISOString(),
    checks: { build: "failed", policies: { passed: 0, required: 1 }, list: [] },
  }),
  pull({
    id: 1475,
    stats: { files: 6, added: 14, removed: 14 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    title: "Upgrade Node to 22 in pipelines",
    group: "updated",
    reviewers: [
      { id: "me", name: "You", vote: -5, required: false },
      { id: "jonas", name: "Jonas B.", vote: 5, required: false },
    ],
    author: { id: "sara", name: "Sara K." },
    repository: "infra",
    source: "chore/node22",
    created: new Date(now - 24 * HOUR).toISOString(),
  }),
  pull({
    id: 1466,
    stats: { files: 7, added: 140, removed: 61 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    title: "Order history: infinite scroll",
    group: "reviewed",
    reviewers: [
      { id: "me", name: "You", vote: 10, required: false },
      { id: "jonas", name: "Jonas B.", vote: 0, required: false },
    ],
    author: { id: "mikael", name: "Mikael R." },
    source: "mr/order-scroll",
    created: new Date(now - 48 * HOUR).toISOString(),
  }),
  pull({
    id: 1484,
    stats: { files: 7, added: 114, removed: 6 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    title: "Account header: split layout",
    group: "yours",
    reviewers: [
      { id: "anna", name: "Anna L.", vote: -5, required: false },
      { id: "jonas", name: "Jonas B.", vote: 0, required: false },
    ],
    toWorkThrough: 3,
    author: { id: "me", name: "You" },
    repository: "shop-web",
    source: "claude/account-header",
    created: new Date(now - HOUR).toISOString(),
  }),
];

/** The V-Review board's change: the account header's split layout, as Claude wrote it. */
const line = (kind: "context" | "add" | "del", text: string, old?: number, now?: number) => ({
  kind,
  text,
  ...(old === undefined ? {} : { old }),
  ...(now === undefined ? {} : { new: now }),
});
const file = (
  path: string,
  status: FileDiff["status"],
  added: number,
  removed: number,
  lines = [line("add", "", undefined, 1)],
): FileDiff => ({
  path,
  status,
  binary: false,
  added,
  removed,
  blob: `blob-${path}`,
  hunks: [{ oldStart: 1, oldLines: removed, newStart: 1, newLines: added, section: "", lines }],
});
const diffs: FileDiff[] = [
  file("src/settings/AccountPage.tsx", "modified", 4, 2, [
    line("context", "  return (", 41, 41),
    line("context", "    <Page>", 42, 42),
    line("del", '      <Toolbar title="Account" />', 43),
    line("add", "      <SplitHeader", undefined, 43),
    line("add", '        title="Account"', undefined, 44),
    line("add", "        actions={<SaveCancel sticky />}", undefined, 45),
    line("add", "      />", undefined, 46),
    line("context", "      <ProfileSection />", 44, 47),
    line("context", "      <SecuritySection />", 45, 48),
    line("del", "      <FormActions />", 46),
    line("context", "    </Page>", 47, 49),
  ]),
  file("src/settings/SplitHeader.tsx", "added", 38, 0),
  file("src/settings/SaveCancel.tsx", "modified", 6, 1),
  file("src/settings/index.ts", "modified", 1, 0),
  file("tests/AccountPage.test.tsx", "modified", 22, 3),
  file("tests/SplitHeader.test.tsx", "added", 41, 0),
  file("docs/CHANGELOG.md", "modified", 2, 0),
];

/** The V-PR board's pull request: !1482 with Claude's first read, its suggested order and comments. */
const reviewedPull: InboxPull = pull({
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
const chapteredPull: InboxPull = {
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

const pullDiffs: FileDiff[] = [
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

/** The PRD-Overview board's pull request: the chaptered one, with Claude's walkthrough of it and the lines it shows. */
const walkedPull: InboxPull = {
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
const walkedDiffs: FileDiff[] = [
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
].map((f) => ({
  ...f,
  // Where its lines are in the file, so the step knows the diff has them all.
  hunks: f.hunks.map((h) => ({
    ...h,
    oldStart: h.lines.find((l) => l.old)?.old ?? 0,
    oldLines: h.lines.filter((l) => l.old).length,
    newStart: h.lines.find((l) => l.new)?.new ?? 0,
    newLines: h.lines.filter((l) => l.new).length,
  })),
}));

/** The review board: its files by chapter, and one teammate's thread. */
const reviewData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: {
    state: "synced",
    at: new Date(now - 60_000).toISOString(),
    // The walkthrough's tree shows the files by chapter, then folder (plan RX7).
    pulls: [chapteredPull, ...pulls.slice(1)],
    failures: [],
    error: null,
  },
  diffs: [],
  // The board's walkthrough ends with the Generated group (plan RX4).
  pullDiffs: [...pullDiffs, file("package-lock.json", "modified", 214, 37)],
  threads: [
    {
      id: 7,
      status: "active",
      path: "src/payments/PaymentRetryWorker.ts",
      line: 41,
      removed: false,
      iteration: null,
      comments: [
        {
          id: 1,
          author: "Jonas B.",
          text: "Nit: name it enqueueRetry so it reads as a side effect.",
          published: new Date(now - 40 * 60_000).toISOString(),
        },
      ],
    },
  ],
};

/** The review session of the board's pull request, as main lists it. */
const reviewSession: SessionInfo = {
  id: "9",
  cwd: "/Users/me/Library/Application Support/MoonVane/pull-clones/contoso/r-web-shop-pr-1482",
  state: "running",
  startedAt: now,
  readOnly: true,
  pull: {
    organization: chapteredPull.organization,
    repositoryId: chapteredPull.repositoryId,
    repository: chapteredPull.repository,
    source: chapteredPull.source,
    id: chapteredPull.id,
    title: chapteredPull.title,
  },
};

const onePane = (id: string) => ({ kind: "pane" as const, id: `p${id}`, tabs: [id], active: id });

/** The PRD-Range boards' file: !1482's webhook, with three added lines to comment on together. */
const webhookDiffs: FileDiff[] = pullDiffs.map((f) =>
  f.path === "src/webhooks/stripe.ts"
    ? {
        ...f,
        hunks: [
          {
            oldStart: 18,
            oldLines: 9,
            newStart: 18,
            newLines: 10,
            section: "",
            lines: [
              line("context", "export async function onDeclined(event: DeclinedEvent) {", 18, 18),
              line("context", "  const order = await orders.find(event.orderId)", 19, 19),
              line("context", "  if (!order) return", 20, 20),
              line("del", "  await psp.charge(order)", 21),
              line("del", "  await markPaid(order)", 22),
              line("add", '  await queue.add("retry", { orderId: order.id })', undefined, 21),
              line("add", "  await markPending(order)", undefined, 22),
              line("add", '  await audit.log("retry.queued", order.id)', undefined, 23),
              line("context", "}", 23, 24),
              line("context", "", 24, 25),
              line("context", "export const handlers = { declined: onDeclined }", 25, 26),
              line("context", "", 26, 27),
            ],
          },
        ],
      }
    : f,
);
const rangeData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: {
    state: "synced",
    at: new Date(now - 60_000).toISOString(),
    pulls: [chapteredPull, ...pulls.slice(1)],
    failures: [],
    error: null,
  },
  diffs: [],
  pullDiffs: webhookDiffs,
};
/** Opens !1482's webhook in Split, where the PRD-Range boards draw it. */
async function openWebhook(p: Page) {
  await startReview(p);
  await p.getByRole("article", { name: "src/payments/PaymentRetryWorker.ts" }).waitFor();
  await p.getByRole("button", { name: "Split" }).click();
  await p.keyboard.press("Meta+p");
  await p.keyboard.type("stripe");
  await p.keyboard.press("Enter");
  const webhook = p.getByRole("article", { name: "src/webhooks/stripe.ts" });
  await webhook.locator(".kd-review-hunk[data-split]").getByText("markPending").waitFor();
  return webhook;
}

/** The PRD-Iterations board's pushes: Anna opened the PR, then pushed three commits. */
const boardPushes: PullIteration[] = [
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
const yourPull: InboxPull = pull({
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
const yourThreads = [
  yourThread(1, "Jonas B.", "src/admin/AdminTable.tsx", 48, "Amount gets clipped at 1280px with the new column."),
  yourThread(2, "Anna L.", "src/admin/AdminTable.tsx", 12, "Could the column be hidden for support roles?"),
  yourThread(3, "Jonas B.", "src/admin/retryStatus.ts", 30, "Rename status to retryState?"),
  yourThread(4, "Anna L.", "README.md", null, 'Nit: typo in "recieve".'),
];

/** The C-queue board's Needs you, which the Space leader's board opens over too. */
const queue: BridgeData = {
  past,
  sessions,
  waiting: [
    {
      sessionId: "1",
      since: Date.now() - 2 * 60_000,
      card: {
        id: "q",
        kind: "question",
        questions: [
          {
            question: "Which layout should the session list use?",
            header: "Layout",
            multiSelect: false,
            options: [
              { label: "Grouped by project", description: "Projects as headings, sessions under each." },
              {
                label: "One list, waiting first (Recommended)",
                description: "Sorted by state; the project is on each row.",
              },
              { label: "Pinned plus recent", description: "Pin what you care about; the rest by time." },
            ],
          },
        ],
      },
    },
    {
      sessionId: "2",
      since: Date.now() - 60_000,
      card: { id: "a", kind: "approval", tool: "Bash", detail: "npm test -- sheet", rule: null },
    },
  ],
  inbox: { state: "signed-out" },
  diffs: [],
};

/** Needs you with an approval and two questions Claude asked in the chats (board 5A of the While you're away canvas). */
const askedQueue: BridgeData = {
  ...queue,
  sessions: sessions.map((s) => {
    if (s.id === "3")
      return { ...s, asked: { question: "Which account may I use as a test?", at: Date.now() - 130 * 60_000 } };
    if (s.id === "4")
      return {
        ...s,
        asked: { question: "Should the limit be a setting or a constant?", at: Date.now() - 34 * 60_000 },
      };
    return s;
  }),
  waiting: queue.waiting.slice(1),
};

/** What a session of the Workspace board says as the window connects to it: its last line. */
const lastLine = (cwd: string, text: string) => [
  {
    type: "hello",
    context: { cwd, forkOf: null, sessionId: null },
    auth: "subscription",
    threadId: cwd,
    messages: [{ id: "m1", role: "assistant", parts: [{ type: "text", content: text }] }],
    cards: [],
    openScreens: [],
    busy: false,
    handover: null,
    stopped: false,
  },
];

/**
 * The Workspace · A board's sidebar: api-fix alone, Payments as checkout-ui beside payment-api over webhooks (webhooks
 * focused), a group of review-ui and review-api, then docs and spike-cache.
 */
const workspace: BridgeData = (() => {
  const named: [string, string, string][] = [
    ["api-fix", "/Users/me/Projects/shop/api", "Fixed the 500 on /orders and added a test for it."],
    ["checkout-ui", "/Users/me/Projects/shop/web", "Editing src/checkout/Summary.tsx."],
    ["payment-api", "/Users/me/Projects/shop/api", "Added the refund endpoint. Its tests pass."],
    ["webhooks", "/Users/me/Projects/shop/hooks", "One answer before I write the retry job."],
    ["review-ui", "/Users/me/Projects/shop/web", "Review sent with 4 comments."],
    ["review-api", "/Users/me/Projects/shop/api", "I want to run the API tests before I review the rest."],
    ["docs", "/Users/me/Projects/kladler/docs", "Writing guide/workspace.md."],
    ["spike-cache", "/Users/me/Projects/spikes/cache", "Redis wins once the keys stop fitting in memory."],
  ];
  const pane = (id: string, tabs: string[]) => ({ kind: "pane" as const, id, tabs, active: tabs[0] as string });
  const alone = (id: string) => ({ id: `w${id}`, root: pane(`p${id}`, [id]), focus: id });
  return {
    past,
    sessions: named.map(([title, cwd], i) => ({
      id: String(i + 1),
      title,
      cwd,
      state: "running" as const,
      startedAt: now - HOUR,
    })),
    said: Object.fromEntries(named.map(([, cwd, text], i) => [String(i + 1), lastLine(cwd, text)])),
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
    workspaces: [
      alone("1"),
      {
        id: "w2",
        root: {
          kind: "split",
          id: "s1",
          dir: "row",
          ratio: 0.5,
          a: pane("p2", ["2"]),
          b: { kind: "split", id: "s2", dir: "col", ratio: 0.5, a: pane("p3", ["3"]), b: pane("p4", ["4"]) },
        },
        focus: "4",
      },
      { id: "w5", root: pane("p5", ["6", "5"]), focus: "6" },
      alone("7"),
      alone("8"),
    ],
  };
})();

/** Three sessions in two folders, and a history to pick a folder from: what a new session's board is drawn with. */
const newSession: BridgeData = (() => {
  const at = Date.now();
  const hour = 3_600_000;
  const folders: [string, string, number][] = [
    ["shop-web", "/Users/me/work/shop-web", at - 0.03 * hour],
    ["checkout-api", "/Users/me/work/checkout-api", at - 5 * hour],
    ["dotfiles", "/Users/me/dotfiles", at - 30 * hour],
    ["docs-site", "/Users/me/work/docs-site", at - 72 * hour],
  ];
  return {
    past: folders.map(([title, cwd, lastModified], i) => ({
      ...{ sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2${i}`, title, cwd, lastModified },
      ...{ gitBranch: "main", screens: 0, decisions: 0, repository: cwd },
    })),
    sessions: [
      { id: "1", title: "Refund emails", cwd: "/Users/me/work/shop-web", state: "running", startedAt: at },
      {
        ...{ id: "2", title: "Retry failed webhooks", cwd: "/Users/me/work/checkout-api" },
        ...{ state: "running", startedAt: at - hour / 4 },
      },
      { id: "3", title: "Gift card codes", cwd: "/Users/me/work/shop-web", state: "running", startedAt: at - hour / 2 },
    ],
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
    folder: { ...cartFolder(at), cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 0 } } },
  };
})();

/** What the PN boards write on home, and the plan Claude makes of it. */
const PLAN_GOAL = "Rewrite the checkout as one page, with payments in a service of their own that survives retries";
const planDraft = {
  name: "Checkout rewrite",
  goal: null,
  phases: [
    {
      name: "Map the cart",
      steps: ["List every place that reads or writes the cart", "Write the cart's states to docs/cart.md"],
    },
    {
      name: "Payment service",
      steps: [
        "Move the card charge out of the checkout page into src/payments",
        "Retry a failed charge with the same idempotency key",
        "Test a timeout, a declined card and a double click",
      ],
    },
    {
      name: "One-page checkout",
      steps: [
        "Put address, delivery and payment on one page",
        "Keep what is typed when the session expires",
        "Test it with the keyboard only",
      ],
    },
    {
      name: "Turn it on",
      steps: ["Put the new checkout behind the checkout-v2 flag", "Remove the old checkout pages once the flag is on"],
    },
  ],
};
/** Opens home's menu of where the message goes. */
const whereMenu = async (p: Page) => {
  await p.getByRole("button", { name: /^Where it runs/ }).click();
  // The menu shows a moment before it takes the focus, and a key pressed in between is lost.
  await p
    .locator('[role="menu"]:focus-within')
    .getByRole("menuitem", { name: /^Coordinate/ })
    .waitFor();
};
/** Home on shop-web, with the CO boards' goal written and Coordinate picked. */
const coordinateOnHome = async (p: Page) => {
  // Home opens in the folder of the session shown last, shop-api.
  await p.keyboard.press("Meta+o");
  await p.getByRole("menuitem", { name: /^shop-web/ }).click();
  await p.getByRole("textbox", { name: "Message Claude" }).fill(COORDINATE_GOAL);
  await whereMenu(p);
  await p.keyboard.press("2");
  await p.getByRole("button", { name: "Where it runs: Coordinate" }).waitFor();
  await p.mouse.move(0, 0);
  await p.getByRole("button", { name: /^Continue / }).waitFor();
};
/** Opens Run as phases with the PN boards' goal written on home. */
const planMenu = async (p: Page) => {
  await p.getByRole("textbox", { name: "Message Claude" }).fill(PLAN_GOAL);
  await whereMenu(p);
  await p.keyboard.press("p");
  await p
    .locator('[role="menu"]:focus-within')
    .getByRole("menuitem", { name: /^New plan/ })
    .waitFor();
};
const planGoal = async (p: Page) => {
  await planMenu(p);
  await p.keyboard.press("n");
  await p.getByRole("textbox", { name: "What should be done at the end?" }).waitFor();
};
const draftPlan = async (p: Page) => {
  await planGoal(p);
  await p.keyboard.press("Meta+Enter");
};
/** Claude's plan, with the caret in phase 2 as drawn. */
const drafted = async (p: Page) => {
  await draftPlan(p);
  await p.getByRole("textbox", { name: "Phase 2", exact: true }).click();
};

/** Claude's plan, with a change to it asked for. */
const changePlan = async (p: Page) => {
  await draftPlan(p);
  await p
    .getByRole("textbox", { name: /^Ask Claude to change it/ })
    .fill("Split phase 2, the retries are a job of their own");
  await p.keyboard.press("Enter");
};
const [cart, , ...rest] = planDraft.phases;
const planChange = {
  did: "Claude split phase 2 into two and kept the rest.",
  plan: {
    ...planDraft,
    goal: PLAN_GOAL,
    phases: [
      ...(cart ? [cart] : []),
      {
        name: "Move the card charge",
        steps: [
          "Move the card charge out of the checkout page into src/payments",
          "Keep the old checkout working on top of it",
        ],
      },
      {
        name: "Retry failed charges",
        steps: [
          "Retry a failed charge with the same idempotency key",
          "Test a timeout, a declined card and a double click",
        ],
      },
      ...rest,
    ],
  },
};

/** The plans the PN boards' folder has left to do. */
const openPlans = [
  { name: "Checkout rewrite", phases: 5, next: { number: 3, name: "Order emails" } },
  { name: "Move to Node 26", phases: 3, next: { number: 1, name: "Update the build" } },
].map((plan) => ({ ...plan, file: `/Users/me/work/shop-web/docs/plans/${plan.name}.md` }));

/** The session the *Run a phase* boards run phase 3 in, beside home's others. */
const emailSessions: SessionInfo[] = [
  {
    ...{ id: "1", title: "Order email total", cwd: "/Users/me/work/shop-web" },
    ...{ state: "running", startedAt: now - 3 * HOUR },
  },
  ...(newSession.sessions?.slice(1) ?? []),
];
const emailPlan = {
  file: "docs/plans/checkout-rewrite.md",
  path: "/Users/me/work/shop-web/docs/plans/checkout-rewrite.md",
  title: "Checkout rewrite",
  phases: ["Map the cart", "Payment service", "Order emails", "One-page checkout", "Turn it on"].map((name, i) => ({
    ...{ number: i + 1, name },
    done: i < 2,
  })),
  ...{ current: 3, handoffs: [], error: null },
};

/** The plan reaches the window a moment after the session does. */
const planShows = (p: Page) => p.locator(".kd-plan-pane").waitFor();

const listData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: { state: "synced", at: new Date(now - 60_000).toISOString(), pulls: pullList(now), failures: [], error: null },
  diffs: [],
  pullDiffs: orderDiffs,
};

/** The list as each state of the sync leaves it (the canvas' page "Waiting, empty and broken"). */
const twoHoursAgo = new Date(now - 2 * 60 * 60_000).toISOString();
const unavailable = "503, service unavailable";
const inboxOf = (pulls: InboxPull[], over: Partial<Extract<Inbox, { state: "synced" }>> = {}): Inbox => ({
  state: "synced",
  at: new Date(now - 60_000).toISOString(),
  pulls,
  failures: [],
  error: null,
  ...over,
});
const yesterday = new Date(new Date(now - 24 * 60 * 60_000).setHours(17, 42)).toISOString();
const syncStates: Record<string, Inbox> = {
  "PL-four": inboxOf(fourPulls(now)),
  "PL-starting": inboxOf(pullList(now), { at: yesterday, kept: true }),
  "PL-first": {
    state: "syncing",
    progress: { organizations: ["contoso"], found: 22, all: true, read: 14, claudeReads: true },
  },
  "PL-done": inboxOf(
    byNext(pullList(now), now)
      .filter((e) => ["others", "deps", "drafts"].includes(e.group))
      .map((e) => e.pull),
  ),
  "PL-empty": inboxOf([]),
  "PL-offline": inboxOf(pullList(now), { at: twoHoursAgo, error: "MoonVane can't reach Azure DevOps", offline: true }),
  "PL-expired": inboxOf(pullList(now), {
    at: twoHoursAgo,
    error: "Azure DevOps refused the sign-in",
    signInRefused: true,
  }),
  "PL-error": inboxOf(pullList(now), {
    failures: [{ organization: "contoso-legacy", error: unavailable, partial: false }],
  }),
  "PL-failed": { state: "failed", error: unavailable },
  "PL-out": { state: "signed-out" },
};
async function find(p: Page, text: string) {
  await p.getByRole("button", { name: "Order history: load more orders as you scroll" }).waitFor();
  await p.keyboard.press("/");
  await p.keyboard.type(text);
}

/** Opens the reader's own pull request that conflicts, as the PL-own boards draw it. */
const openOwn = (p: Page) =>
  p.getByRole("button", { name: "Checkout: keep the cart when the session expires" }).click();

/** #4211's question comes in at 09:30, a quarter of an hour after the window opened, and two minutes go by. */
async function askedByDateFilter(p: Page) {
  await p.getByText("3 sessions · 3 working").first().waitFor();
  await p.clock.fastForward("15:02");
  await p.evaluate((card) => {
    (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "card", card }, "3");
  }, endDate);
  await p.getByText("1 needs you · 2 working").first().waitFor();
  await p.clock.fastForward("02:00");
}

/** Opens #4211 Date filter, 17 minutes into its brief. */
async function openDateFilter(p: Page) {
  // A coordinator's sessions have no number of their own: the row under the coordinator's opens it.
  await p
    .locator(".kd-sidebar")
    .getByRole("button", { name: /^#4211 Date filter/ })
    .click();
  await p.mouse.move(0, 0);
  await p.getByRole("heading", { name: "Coordinator · brief" }).waitFor();
  // A row counts from when the window saw its session start, so the clock moves on rather than the data back.
  await p.clock.fastForward("17:02");
  await p.getByText("Working · 17m").first().waitFor();
}

/** ⌘⌫ on that session. */
async function archiveDateFilter(p: Page) {
  await openDateFilter(p);
  await p.keyboard.press("Meta+Backspace");
  await p.getByText("Claude is working on this.").waitFor();
}

/** Its files so far aren't committed. */
function dateFilterAtWork(): BridgeData {
  const data = briefedSessions();
  const left = { activeAt: clockAt(8, 41), workLeft: { files: 3, commits: 0 } };
  return { ...data, sessions: data.sessions.map((s) => (s.link === "9f2c41d7" ? { ...s, ...left } : s)) };
}

/** When the window opened on the boards drawn a while after 08:41. */
const OPENED_AT: Record<string, number> = {
  ...{ "CO-card": clockAt(9, 15), "CO-needs-card": clockAt(9, 15), "CO-stopped": clockAt(12, 56) },
  ...{ "CO-session-asked": clockAt(12, 35), "CO-session-done": clockAt(14, 0) },
  ...{ "CO-passes-on": clockAt(12, 35), "CO-rule-draft": clockAt(12, 35), "CO-needs-asked": clockAt(12, 35) },
  ...{ "CO-needs-quiet": clockAt(12, 0), "CO-rules": clockAt(12, 8), "CO-notes": clockAt(12, 8) },
  ...{ "CO-session-stopped": clockAt(13, 46), "CO-session-ended": clockAt(13, 46), "CO-folder-gone": clockAt(13, 46) },
  ...{
    "CO-decided": clockAt(12, 8),
    "CO-taken-back": clockAt(12, 8),
    "CO-taking-back": clockAt(12, 8),
    "CO-opened-again": clockAt(12, 16),
    "CO-session-taken-back": clockAt(12, 8),
  },
  ...{ "CO-limit": clockAt(13, 49), "CO-limit-raised": clockAt(13, 51), "CO-done-again": clockAt(13, 51) },
  ...{ "CO-conflict": clockAt(13, 15), "CL-rows": clockAt(9, 3) },
  ...{ "CL-open": clockAt(9, 16), "CL-no-gh": clockAt(9, 16), "CL-asks": clockAt(9, 20), "CL-done": clockAt(9, 35) },
  ...{ "CL-review": clockAt(9, 35), "CL-home": clockAt(9, 42) },
  ...{ "CO-back": REOPENED_AT },
  ...{
    "CO-done": clockAt(9, 11),
    "CO-landing": clockAt(9, 11),
    "CO-uncommitted": clockAt(9, 11),
    "CO-landed": clockAt(9, 15),
  },
};

/** #4211 works for 6 minutes and #4215 for 2, on the boards that show what the coordinator decided. */
async function twoWork(p: Page): Promise<void> {
  await p.getByText("3 sessions · 1 working · 1 done").first().waitFor();
  await p.clock.fastForward("04:00");
  await p.evaluate(() => {
    (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "4");
  });
  await p.getByText("Working · now").first().waitFor();
  await p.clock.fastForward("02:00");
  await p.getByText("Working · 6m").first().waitFor();
}

/** A minute after #4215 asked in its chat, with #4211 at work for 6. */
async function askedYou(p: Page): Promise<void> {
  await p.getByText("1 needs you · 1 working · 1 done").first().waitFor();
  await p.clock.fastForward("06:02");
  await p.getByText("Working · 6m").first().waitFor();
  await p.getByText("Asked you · 1m").first().waitFor();
}

/** The folder home reads on the CL boards, before what it says of the cloud. */
/** What the CSV session's branch holds once it is done (board CL-done); CL-open has its first three files and two commits. */
const CSV_FILES = [
  { path: "export.ts", added: 58, removed: 4 },
  { path: "csv.ts", added: 41, removed: 0 },
  { path: "toolbar.tsx", added: 12, removed: 5 },
  { path: "list.tsx", added: 9, removed: 3 },
  { path: "csv.test.ts", added: 52, removed: 0 },
  { path: "strings.ts", added: 12, removed: 0 },
];
/** What Review shows of the CSV session's branch: `CSV_FILES` in the list's order, with the lines of three of them. */
const CSV_DIFFS: FileDiff[] = [
  file("csv.test.ts", "added", 52, 0, [
    line("add", 'import { expect, it } from "vitest";', undefined, 1),
    line("add", 'import { writeCsv } from "./csv";', undefined, 2),
    line("add", "", undefined, 3),
    line("add", 'it("quotes a field with a comma", () => {', undefined, 4),
    line("add", '  expect(writeCsv(["Name"], [["Berg, Ida"]])).toBe(\'Name\\r\\n"Berg, Ida"\');', undefined, 5),
    line("add", "});", undefined, 6),
  ]),
  file("csv.ts", "added", 41, 0, [
    line(
      "add",
      "/** Rows as CSV. A field with a comma, a quote or a line break is quoted (RFC 4180). */",
      undefined,
      1,
    ),
    line("add", "export function writeCsv(columns: string[], rows: string[][]): string {", undefined, 2),
    line("add", '  return [columns, ...rows].map((row) => row.map(field).join(",")).join("\\r\\n");', undefined, 3),
    line("add", "}", undefined, 4),
  ]),
  file("export.ts", "modified", 58, 4, [
    line("context", 'import { writePdf } from "./pdf";', 1, 1),
    line("add", 'import { writeCsv } from "./csv";', undefined, 2),
    line("context", "", 2, 3),
    line("del", "export function exportReports(reports: Report[]) {", 3),
    line("del", "  return writePdf(reports);", 4),
    line("add", "export function exportReports(reports: Report[], format: Format) {", undefined, 4),
    line("add", "  const rows = reports.map(toRow);", undefined, 5),
    line("add", '  if (format === "csv") return writeCsv(COLUMNS, rows);', undefined, 6),
    line("add", "  return writePdf(rows);", undefined, 7),
    line("context", "}", 5, 8),
  ]),
  file("list.tsx", "modified", 9, 3),
  file("strings.ts", "modified", 12, 0),
  file("toolbar.tsx", "modified", 12, 5),
];
const CSV_COMMITS = [
  { sha: "3f9c2a1", subject: "Add the CSV writer" },
  { sha: "b71e04d", subject: "Export the report list as CSV" },
  { sha: "9a40c57", subject: "Test the CSV export" },
];

const cloudFolder = beforeCoordinator.folder ?? { branch: "main", uncommitted: 0, files: [], earlier: 0, last: null };

/** The CSV session when it is done, on the boards CL-done and CL-review. */
const csvDone: BridgeData = {
  ...beforeCoordinator,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      pushed: {
        ...pushedAt(clockAt(9, 31), 3, { added: 184, removed: 12 }),
        ...{ sha: "9a40c57", subject: "Test the CSV export" },
      },
      pull: {
        ...cloudPull(482),
        said: { what: "done", text: "The report list has a CSV export, with tests.", at: clockAt(9, 33) },
      },
      readAt: clockAt(9, 34),
    }),
    linterDone,
  ],
  cloudWork: { "cloud-csv": { files: CSV_FILES, commits: CSV_COMMITS } },
};

/** The worktree the CSV session was brought home to at 09:40 (board CL-home), and the session that goes on there. */
const CSV_HOME = "/Users/me/Library/Application Support/MoonVane/worktrees/shop-web-1a2b3c4d/claude-csv-export";
const csvHome: BridgeData = {
  ...csvDone,
  cloud: (csvDone.cloud ?? []).map((row) =>
    row.id === "cloud-csv" ? { ...row, home: { cwd: CSV_HOME, at: clockAt(9, 40) } } : row,
  ),
  sessions: [
    {
      ...{ id: "2", title: "CSV export for reports", cwd: CSV_HOME, state: "running", startedAt: clockAt(9, 40) },
      worktreeOf: { checkout: "/Users/me/code/shop-web", folder: "/Users/me/code/shop-web" },
      branch: { name: "claude/csv-export", pushed: true },
    },
    ...(csvDone.sessions ?? []),
  ],
  said: { ...csvDone.said, "2": csvDone.said?.["1"] ?? [] },
};

/** The CSV session on Azure DevOps when its newest commit says that it is done, on board CL-azure-done. */
const csvOnAzure: BridgeData = {
  ...csvDone,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      repository: "dev.azure.com/contoso/shop/shop-web",
      pushed: {
        ...pushedAt(clockAt(9, 31), 3, { added: 184, removed: 12 }),
        ...{ sha: "9a40c57", subject: "The report list has a CSV export, with tests." },
        said: { what: "done", text: "The report list has a CSV export, with tests." },
      },
      readAt: clockAt(9, 34),
    }),
  ],
  cloudWork: {
    "cloud-csv": {
      files: CSV_FILES,
      commits: [
        ...CSV_COMMITS.slice(0, 2),
        { sha: "9a40c57", subject: "The report list has a CSV export, with tests." },
      ],
    },
  },
};

/** What Claude drafts for its pull request, on board CL-azure-open. */
const csvOpensPull: BridgeData = {
  ...csvOnAzure,
  cloudPull: {
    title: "Export the report list as CSV",
    description:
      "The report list can be exported as CSV, the way it is exported as PDF today.\n\n- A CSV button beside the PDF one, with the same filters\n- Commas and quotes in names are escaped\n- Tests for the writer and the button",
  },
};

/** The same once Claude opened the pull request it was asked for, on board CL-azure-pull. */
const csvPullOnAzure: BridgeData = {
  ...csvOnAzure,
  cloud: (csvOnAzure.cloud ?? []).map((s) => ({
    ...s,
    pull: {
      ...{ number: 482, draft: true, said: null },
      url: "https://dev.azure.com/contoso/shop/_git/shop-web/pullrequest/482",
    },
  })),
};

/** Each board the main window can show today, the keys that open its view, and the data it is drawn with. */
/** Opens History with a list that throws, so it can't be drawn. */
const failHistory = async (p: Page) => {
  await p.evaluate(`moonvane.history.list = () => {
    throw new TypeError("Cannot read properties of undefined (reading 'lastModified')");
  }`);
  await p.keyboard.press("Meta+y");
  await p.getByRole("heading", { name: "History couldn't be shown" }).waitFor();
};

const authorData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: {
    state: "synced",
    at: new Date(now - 60_000).toISOString(),
    pulls: [yourPull],
    failures: [],
    error: null,
  },
  diffs: [],
  own: {
    id: "own",
    cwd: "/Users/me/pull-clones/contoso/r-web-shop-fix-1507",
    state: "running",
    startedAt: now,
    own: yourPull,
  },
  threads: yourThreads,
  suggestions: [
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
  ],
};

const BOARDS: { board: string; keys: string[]; open: (page: Page) => Promise<void>; data: BridgeData }[] = [
  {
    board: "New-session",
    keys: ["Meta+n"],
    open: (p) => p.getByRole("button", { name: /^Continue / }).waitFor(),
    data: newSession,
  },
  {
    board: "CO-new",
    keys: ["Meta+n"],
    open: coordinateOnHome,
    data: beforeCoordinator,
  },
  {
    board: "CO-where",
    keys: ["Meta+n"],
    open: async (p) => {
      await coordinateOnHome(p);
      await whereMenu(p);
      await p.getByRole("menu", { name: "Where it runs" }).waitFor();
    },
    data: beforeCoordinator,
  },
  {
    board: "CO-pick",
    keys: ["Meta+n"],
    open: async (p) => {
      await coordinateOnHome(p);
      await p.getByRole("combobox", { name: "Mode", exact: true }).selectOption("acceptEdits");
      await p.getByRole("combobox", { name: "Model" }).selectOption("");
      await p.getByText(/^The coordinator of shop-web takes this/).waitFor();
    },
    data: withCoordinator(),
  },
  {
    board: "CL-new",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.keyboard.press("Meta+o");
      await p.getByRole("menuitem", { name: /^shop-web/ }).click();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Add a CSV export to the report list.");
      await p.getByRole("button", { name: /^Where it runs/ }).click();
      await p.getByRole("menuitem", { name: /^Run in cloud/ }).waitFor();
      await p.keyboard.press("4");
      await p.getByRole("button", { name: /^Open on claude\.ai/ }).waitFor();
      await p.getByText(/^Opens claude\.ai with this task filled in/).waitFor();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: /^Continue / }).waitFor();
    },
    data: {
      ...beforeCoordinator,
      folder: {
        ...cloudFolder,
        cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 2 } },
      },
    },
  },
  {
    board: "CL-azure",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.keyboard.press("Meta+o");
      await p.getByRole("menuitem", { name: /^shop-web/ }).click();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Add a CSV export to the report list.");
      await p.getByRole("button", { name: /^Where it runs/ }).click();
      await p.getByRole("menuitem", { name: /^Run in cloud/ }).waitFor();
      await p.keyboard.press("4");
      await p.getByRole("button", { name: /^Open on claude\.ai/ }).waitFor();
      await p.getByText(/^Opens claude\.ai with this task filled in/).waitFor();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: /^Continue / }).waitFor();
    },
    data: {
      ...beforeCoordinator,
      folder: {
        ...cloudFolder,
        cloud: { repository: "dev.azure.com/contoso/shop/shop-web", from: { branch: "main", ahead: 2 } },
      },
    },
  },
  {
    board: "CL-cant",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Fix the login redirect loop.");
      await p.getByRole("button", { name: /^Continue / }).waitFor();
      await p.getByRole("button", { name: /^Where it runs/ }).click();
      await p.getByRole("menuitem", { name: /^Run in cloud/, disabled: true }).waitFor();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: /^Continue / }).waitFor();
    },
    data: {
      ...beforeCoordinator,
      folder: {
        ...cloudFolder,
        cloud: {
          refused: "A cloud session clones from GitHub or Azure DevOps, and its origin is gitlab.com/acme/shop-api.",
        },
      },
    },
  },
  {
    board: "CL-rows",
    keys: [],
    open: async (p) => {
      // Not ⌘1: the session that asks you stands first.
      await p.getByRole("button", { name: /^CSV export for reports/ }).click();
      await p.getByRole("heading", { name: "Nothing on GitHub yet." }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: {
      ...beforeCoordinator,
      cloud: [
        cloudRow("csv", "CSV export for reports", clockAt(9, 2)),
        cloudRow("flaky-checkout", "Flaky checkout test", clockAt(8, 20), {
          pushed: pushedAt(clockAt(8, 50), 3),
          pull: { ...cloudPull(480), said: { what: "asks", text: "Retry the payment step?", at: clockAt(8, 57) } },
        }),
        cloudRow("error-texts", "Translate the error texts", clockAt(8, 30), { pushed: pushedAt(clockAt(8, 51), 2) }),
        cloudRow("search-index", "Rebuild the search index", clockAt(6, 10), { pushed: pushedAt(clockAt(6, 40), 5) }),
        linterDone,
      ],
    },
  },
  {
    board: "CL-open",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Export the report list as CSV" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: {
      ...beforeCoordinator,
      cloud: [
        cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
          ...{ pushed: csvPushed, pull: cloudPull(482), readAt: clockAt(9, 16) },
        }),
        linterDone,
      ],
      cloudWork: { "cloud-csv": { files: CSV_FILES.slice(0, 3), commits: CSV_COMMITS.slice(0, 2) } },
    },
  },
  {
    board: "CL-done",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "The report list has a CSV export, with tests." }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvDone,
  },
  {
    board: "CL-azure-done",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "The report list has a CSV export, with tests." }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvOnAzure,
  },
  {
    board: "CL-azure-open",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.getByRole("button", { name: "Open a pull request…" }).click();
      await p.getByText("Claude’s draft, from the 3 commits").waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvOpensPull,
  },
  {
    board: "CL-azure-pull",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Open pull request 482" }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvPullOnAzure,
  },
  {
    board: "CL-home",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Show the local session" }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvHome,
  },
  {
    board: "CL-review",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: /^Review/ }).click();
      await p.getByRole("heading", { name: "Review" }).waitFor();
      // The colours come from a worker, after the lines.
      await p.getByRole("article", { name: "export.ts" }).locator(".kd-code").first().waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...csvDone, diffs: CSV_DIFFS },
  },
  {
    board: "CL-no-gh",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "MoonVane can’t read the pull request." }).waitFor();
      await p.getByRole("heading", { name: "Pushed 2 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: {
      ...beforeCoordinator,
      cloud: [
        cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
          ...{ pushed: csvPushed, readAt: clockAt(9, 16) },
          unread: { kind: "missing", why: "gh: command not found" },
        }),
        linterDone,
      ],
      cloudWork: { "cloud-csv": { files: CSV_FILES.slice(0, 3), commits: CSV_COMMITS.slice(0, 2) } },
    },
  },
  {
    board: "CL-asks",
    keys: ["Meta+0"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Should the export include archived reports?" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: cloudAsks,
  },
  {
    board: "CO-proposes",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Start 3 sessions" }).waitFor();
      await p.getByText("on Opus 5.5 · high").waitFor();
    },
    data: proposesSessions(),
  },
  {
    board: "CO-working",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("3 sessions · 3 working").first().waitFor();
      await p.clock.fastForward("17:02");
      await p.getByText("Working · 17m").first().waitFor();
      await p.getByText("since 08:58, until something happens").waitFor();
    },
    data: briefedSessions(),
  },
  {
    board: "CO-two",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("main · GitHub · 1 worktree").waitFor();
      await p.clock.fastForward("17:02");
      await p.getByText("Working · 17m").first().waitFor();
      await p.getByText("since 08:58, until something happens").waitFor();
    },
    data: twoRepositories(),
  },
  {
    board: "CO-card",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedByDateFilter(p);
      await p.getByText("2 min, on #4211's card").waitFor();
    },
    data: sessionAsks(),
  },
  {
    board: "CO-needs-card",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedByDateFilter(p);
      await p.getByRole("button", { name: "Answer in Needs you" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("least sure first, then oldest").waitFor();
    },
    data: sessionAsks(),
  },
  {
    board: "CO-session",
    keys: [],
    open: openDateFilter,
    data: briefedSessions(),
  },
  {
    board: "CO-archive-asks",
    keys: [],
    open: async (p) => {
      await archiveDateFilter(p);
      await p.getByText("Its turn has run for 17 min").waitFor();
    },
    data: dateFilterAtWork(),
  },
  {
    board: "CO-archive-later",
    keys: [],
    open: async (p) => {
      await archiveDateFilter(p);
      await p.getByRole("button", { name: "Archive when its turn ends" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("Archived when this turn ends.").waitFor();
    },
    data: dateFilterAtWork(),
  },
  {
    board: "CO-stopped",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Stopped · 3 sessions keep running").first().waitFor();
      await p.clock.fastForward("02:00");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "4");
      });
      await p.getByText("Working · now").first().waitFor();
      await p.clock.fastForward("04:00");
      await p.getByText("Working · 6m").first().waitFor();
    },
    data: coordinatorStopped(),
  },
  {
    board: "CO-conflict",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("2 would conflict · asks you").first().waitFor();
      await p.clock.fastForward("02:00");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "4");
      });
      await p.getByText("Working · now").first().waitFor();
      await p.clock.fastForward("04:02");
      await p.getByText("Working · 6m").first().waitFor();
      await p.getByText("The coordinator has a question").waitFor();
    },
    data: asksWhichFirst(),
  },
  {
    board: "CO-session-stopped",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("no rule lets me restart a session").waitFor();
      await p.getByText("1 stopped · 2 done").first().waitFor();
      // A turn shorter than the chat stands whole at the log's end, with its buttons.
      await p.waitForFunction(() => {
        const log = document.querySelector(".kd-chat");
        return log && log.scrollTop > 0 && log.scrollTop + log.clientHeight > log.scrollHeight - 1;
      });
    },
    data: sessionStopped(),
  },
  {
    board: "CO-needs-quiet",
    keys: [],
    open: async (p) => {
      const working = (id: string) =>
        p.evaluate((session) => {
          (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, session);
        }, id);
      await p.getByText("3 sessions · 1 done").first().waitFor();
      await working("3");
      await p.getByText("3 sessions · 1 working · 1 done").first().waitFor();
      await p.clock.fastForward("04:00");
      await working("4");
      await p.getByText("3 sessions · 2 working · 1 done").first().waitFor();
      await p.clock.fastForward("02:02");
      await p.getByText("Working · 6m").first().waitFor();
      // With the mouse, so nothing in the view has a focus ring.
      await p.getByRole("button", { name: /^Needs you/ }).click();
      await p.mouse.move(0, 0);
      await p.getByText("the last one at 11:05").waitFor();
    },
    data: decidedQuietly(),
  },
  {
    board: "CO-folder-gone",
    keys: [],
    open: async (p) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: "Make the folder again" }).waitFor();
    },
    data: folderGone(),
  },
  {
    board: "CO-session-ended",
    keys: [],
    open: async (p) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "The session's process ended." }).waitFor();
    },
    data: sessionStopped(),
  },
  {
    board: "CO-decided",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("heading", { name: "Decided without you · 2" }).waitFor();
    },
    data: decidedAlone(),
  },
  {
    board: "CO-taken-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("button", { name: "Open #4220" }).waitFor();
    },
    data: takenBack(),
  },
  {
    board: "CO-opened-again",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Told under your word · 1" }).waitFor();
      await p.clock.fastForward("04:00");
      await p.evaluate(() => {
        const { say } = window as unknown as { say: (msg: unknown, id: string) => void };
        for (const id of ["4", "5"]) say({ type: "busy", busy: true }, id);
      });
      await p.getByText("3 sessions · 3 working").first().waitFor();
      await p.clock.fastForward("02:00");
      await p.getByText("Working · 6m").first().waitFor();
    },
    data: openedAgain(),
  },
  {
    board: "CO-taking-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p
        .getByRole("listitem")
        .filter({ hasText: "Told #4215" })
        .getByRole("button", { name: "Take back" })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: "Stop it now" }).waitFor();
    },
    data: takingBack(),
  },
  {
    board: "CO-rules",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("tab", { name: "Rules" }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "Rules" }).waitFor();
    },
    data: itsRules(),
  },
  {
    board: "CO-limit",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Raise for today" }).waitFor();
      await p.clock.fastForward("20:02");
      await p.getByText("Working · 20m").first().waitFor();
    },
    data: windowFull(false),
  },
  {
    board: "CO-done-again",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Both committed what was left and are done again." }).waitFor();
      await p.clock.fastForward("19:00");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "6");
      });
      await p.getByText("4 sessions · 2 working · 2 done").first().waitFor();
      await p.clock.fastForward("01:02");
      await p.getByText("Working · 20m").first().waitFor();
    },
    data: doneAgain(),
  },
  {
    board: "CO-limit-raised",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Raised for today.").waitFor();
      await p.clock.fastForward("20:02");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "6");
      });
      await p.getByText("4 sessions · 2 working · 2 done").first().waitFor();
      await p.getByText("Working · 20m").first().waitFor();
    },
    data: windowFull(true),
  },
  {
    board: "CO-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Decided without you · 2" }).waitFor();
      await p.getByText("4 sessions · 2 working · 2 done").first().waitFor();
    },
    data: backAfterQuit(),
  },
  {
    board: "CO-done",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Open Landing" }).waitFor();
    },
    data: allFourDone(),
  },
  {
    board: "CO-landing",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Open Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("built on 2, so it goes after it").waitFor();
    },
    data: allFourDone(),
  },
  {
    board: "CO-uncommitted",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: "Push the 2 ready" }).waitFor();
    },
    data: twoUncommitted(),
  },
  {
    board: "CO-landed",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("built on 2, so it goes after it").waitFor();
    },
    data: allFourLanded(),
  },
  {
    board: "CO-notes",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("tab", { name: "Notes" }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "Notes", exact: true }).waitFor();
    },
    data: itsNotes(),
  },
  {
    board: "CO-passes-on",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedYou(p);
      await p.getByText("1 min, on #4215's question").waitFor();
    },
    data: passesOn(),
  },
  {
    board: "CO-rule-draft",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedYou(p);
      await p.getByRole("button", { name: "Make it a rule" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("draft, from #4215's question at 12:40").waitFor();
    },
    data: passesOn(),
  },
  {
    board: "CO-needs-asked",
    keys: [],
    open: async (p) => {
      await askedYou(p);
      await p.getByRole("button", { name: /^Needs you/ }).click();
      await p.mouse.move(0, 0);
      await p.getByText("passed on by the coordinator").waitFor();
    },
    data: passesOn(),
  },
  {
    board: "CO-session-taken-back",
    keys: [],
    open: async (p) => {
      await twoWork(p);
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4220 Dependency upgrade/ })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "Coordinator · taken back at 12:12" }).waitFor();
    },
    data: takenBack(),
  },
  {
    board: "CO-session-asked",
    keys: [],
    open: async (p) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      // What the board has in the message box.
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Yes, add it. Pin the version.");
      await p.keyboard.press("Escape");
      await p.mouse.move(0, 0);
      await p.getByText("Your word: “#4211 goes first if two collide”").waitFor();
      await askedYou(p);
      await p.getByText("1 min ago, in the chat").waitFor();
    },
    data: toldUnderWord(),
  },
  {
    board: "CO-session-done",
    keys: [],
    open: async (p) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      await p.mouse.move(0, 0);
      await p.getByText("Report to the coordinator.").waitFor();
    },
    data: sessionReports(),
  },
  {
    board: "PN-menu",
    keys: ["Meta+n"],
    open: async (p) => {
      await whereMenu(p);
      await p.keyboard.press("p");
      await p.getByRole("menuitem", { name: /^Checkout rewrite/ }).waitFor();
    },
    data: { ...newSession, openPlans },
  },
  {
    board: "PN-run-here",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: /Model, effort and mode/ }).click();
      await p.getByRole("button", { name: "Run as phases…" }).click();
      await p.getByRole("button", { name: /^Run phase 3/ }).waitFor();
    },
    data: { ...newSession, sessions: emailSessions, openPlans, said: { "1": [emailHello(now, false)] } },
  },
  {
    board: "PN-running-here",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("I already know the emails").first().waitFor();
      await planShows(p);
    },
    data: {
      ...newSession,
      sessions: emailSessions,
      said: { "1": [emailHello(now, true)] },
      plans: { "1": emailPlan },
    },
  },
  {
    board: "PN-own",
    keys: ["Meta+n"],
    open: async (p) => {
      await whereMenu(p);
      await p.keyboard.press("p");
      await p.getByRole("menuitem", { name: /^New plan/ }).waitFor();
      await p.keyboard.press("n");
      await p.getByRole("button", { name: "Write it myself" }).click();
      await p.getByText(/git-ignored$/).waitFor();
    },
    data: newSession,
  },
  { board: "PN-menu-none", keys: ["Meta+n"], open: planMenu, data: newSession },
  { board: "PN-goal", keys: ["Meta+n"], open: planGoal, data: newSession },
  {
    board: "PN-drafting",
    keys: ["Meta+n"],
    open: async (p) => {
      await draftPlan(p);
      await p.locator(".kd-sheet .kd-working-time").waitFor();
    },
    data: { ...newSession, planDraft: null },
  },
  {
    board: "PN-failed",
    keys: ["Meta+n"],
    open: async (p) => {
      await draftPlan(p);
      await p.getByRole("alert").waitFor();
    },
    data: { ...newSession, planDraft: "it took longer than 5 minutes and was stopped" },
  },
  { board: "PN-draft", keys: ["Meta+n"], open: drafted, data: { ...newSession, planDraft } },
  {
    board: "PN-changing",
    keys: ["Meta+n"],
    open: async (p) => {
      await changePlan(p);
      await p.locator(".kd-sheet .kd-working-time").waitFor();
    },
    data: { ...newSession, planDraft },
  },
  {
    board: "PN-changed",
    keys: ["Meta+n"],
    open: async (p) => {
      await changePlan(p);
      await p.getByRole("button", { name: "Undo the change" }).waitFor();
    },
    data: { ...newSession, planDraft, planChange },
  },
  {
    board: "C-queue",
    keys: ["Meta+0"],
    open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor(),
    data: queue,
  },
  {
    // The sketch of the group alone, beside the whole window.
    board: "AW-asked",
    keys: ["Meta+0", "j"],
    open: (p) => p.getByRole("button", { name: /^Answer/ }).waitFor(),
    data: askedQueue,
  },
  {
    board: "K-leader",
    // Needs you puts focus on its open card, where Space opens the leader rather than pressing anything.
    keys: ["Meta+0", " "],
    open: (p) => p.getByRole("dialog", { name: "Space: what comes next" }).waitFor(),
    data: queue,
  },
  {
    board: "K-command",
    keys: ["Meta+0", ":", "s", "e"],
    open: (p) => p.getByRole("listbox", { name: "Commands" }).waitFor(),
    data: queue,
  },
  {
    board: "K-hints",
    keys: ["Meta+0", "f"],
    open: (p) => p.locator(".kd-hint").first().waitFor(),
    data: queue,
  },
  {
    board: "Workspace",
    keys: ["Meta+2"],
    open: (p) => p.getByRole("region", { name: "webhooks pane" }).waitFor(),
    data: workspace,
  },
  {
    board: "Workspace-keys",
    keys: ["Meta+2"],
    // The view's message box takes the first keys: Esc leaves it, so Space is the leader's.
    open: async (p) => {
      await p.getByRole("region", { name: "webhooks pane" }).waitFor();
      await p.keyboard.press("Escape");
      await p.keyboard.press(" ");
      await p.keyboard.press("w");
      await p.getByRole("dialog", { name: "Space w: Panes" }).waitFor();
    },
    data: workspace,
  },
  {
    board: "F-Empty-Needs",
    keys: ["Meta+0"],
    open: (p) =>
      p
        .getByRole("button", { name: /New session/ })
        .last()
        .waitFor(),
    data: { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Empty-PRs",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByText(/^No pull request waits on you/).waitFor(),
    data: {
      past,
      sessions: quiet,
      waiting: [],
      inbox: { state: "synced", at: new Date(now - 60_000).toISOString(), pulls: [], failures: [], error: null },
      diffs: [],
    },
  },
  {
    board: "F-Empty-PRs-out",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("button", { name: /^Open Settings/ }).waitFor(),
    data: { past, sessions: quiet, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Empty-Review",
    keys: ["Meta+1", "Meta+Shift+r"],
    open: (p) => p.getByText(/^No changes in this scope/).waitFor(),
    data: { past, sessions: quiet, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Failed",
    keys: [],
    open: failHistory,
    data: { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Failed-open",
    keys: [],
    open: async (p) => {
      await failHistory(p);
      await p.getByRole("button", { name: "What went wrong" }).click();
      await p.getByText(/It is in MoonVane's log/).waitFor();
    },
    data: { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "PL-list",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: /^Review Mikael/ }).waitFor(),
    data: listData,
  },
  {
    board: "PL-reading",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: /^Review Anna/ }).waitFor(),
    data: {
      ...listData,
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: readingList(now),
        failures: [],
        error: null,
      },
    },
  },
  { board: "PL-own", keys: ["Meta+Shift+p"], open: openOwn, data: listData },
  {
    board: "PL-merge",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Receipt email: show VAT per line" }).click();
      await p.getByRole("button", { name: /^Merge…/ }).click();
    },
    data: listData,
  },
  {
    board: "PL-yours",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p
        .getByRole("radiogroup", { name: "Show" })
        .getByText(/^Yours/)
        .click();
      await p.getByRole("button", { name: "Account header: split layout" }).click();
      await p.getByRole("button", { name: /^Draft answers/ }).waitFor();
    },
    data: listData,
  },
  {
    board: "PL-view",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Order history: load more orders as you scroll" }).waitFor();
      await p.keyboard.press("v");
      await p.getByRole("menuitem", { name: /^Only one repository/ }).click();
      await p.getByRole("menuitem", { name: "shop-api" }).click();
      await p.getByRole("button", { name: /^Checkout: retry/ }).waitFor();
      await p.keyboard.press("v");
      await p.getByRole("menuitemcheckbox", { name: "Only shop-api" }).hover();
    },
    data: listData,
  },
  {
    board: "PL-find",
    keys: ["Meta+Shift+p"],
    open: (p) => find(p, "ledger"),
    data: listData,
  },
  {
    board: "PL-find-none",
    keys: ["Meta+Shift+p"],
    open: (p) => find(p, "refund policy"),
    data: listData,
  },
  ...Object.entries(syncStates).map(([board, inbox]) => ({
    board,
    keys: ["Meta+Shift+p"],
    open: (p: Page) => p.getByRole("heading", { name: "Pull requests", exact: true }).waitFor(),
    data: { ...listData, inbox },
  })),
  {
    board: "PL-missing",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("button", { name: /^Import prices/ }).click(),
    data: { ...listData, inbox: inboxOf(missingList(now)) },
  },
  {
    board: "PL-folds",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Order history: load more orders as you scroll" }).click();
      await p.getByRole("button", { name: "5 dependency updates" }).click();
      await p
        .locator(".kd-list")
        .getByRole("button", { name: /^Review 4 together/ })
        .waitFor();
    },
    data: listData,
  },
  {
    board: "V-PR",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      // The rail repeats the thread's text in its card; below 960px there is no rail and the thread waits in a sheet.
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
    },
    data: reviewData,
  },
  {
    board: "PRD-Session",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
      await p.getByText(/^Reviewing · 0 of 5 files/).waitFor();
      await p.locator(".kd-review-row .kd-code").first().waitFor();
    },
    data: { ...reviewData, review: reviewSession },
  },
  {
    board: "PRD-SessionSplit",
    keys: ["Meta+4"],
    open: async (p) => {
      await p.getByRole("tab", { name: /^Files/ }).click();
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
    },
    data: {
      ...reviewData,
      sessions: [...sessions, reviewSession],
      said: {
        "4": lastLine("/Users/me/Projects/kladler", "Drawing the four states first, then wiring app.dock.setIcon."),
      },
      workspaces: sessions.map(({ id }) => ({
        id: `w${id}`,
        root:
          id === "4"
            ? { kind: "split", id: "s4", dir: "row", ratio: 0.5, a: onePane("4"), b: onePane("9") }
            : onePane(id),
        focus: id === "4" ? "9" : id,
      })),
    },
  },
  {
    board: "F-GoTo",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("article", { name: "src/payments/PaymentRetryWorker.ts" }).waitFor();
      await p.keyboard.press("Meta+p");
      await p.keyboard.type("retry");
      await p
        .getByRole("option", { name: /PaymentRetryWorker/ })
        .first()
        .waitFor();
    },
    data: rangeData,
  },
  {
    board: "PRD-Range",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      const webhook = await openWebhook(p);
      const number = (n: number) => webhook.locator(`.kd-review-row[data-side="new"][data-at="${n}"]`);
      // The numbers are drawn at the line's left edge.
      const position = { x: 40, y: 10 };
      await number(21).hover({ position });
      await p.mouse.down();
      await number(23).hover({ position });
      await p.mouse.up();
      await p.keyboard.type(
        "These three belong together. Queue the retry in one place so a new event can't skip the log.",
      );
    },
    data: rangeData,
  },
  {
    board: "PRD-Threads",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: /^Threads · / }).click();
      await p.getByText("Backoff of 1, 2, 4 minutes feels short").first().waitFor();
    },
    data: {
      review: reviewSession,
      past,
      sessions,
      waiting: [],
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: [reviewedPull, ...pulls.slice(1)],
        failures: [],
        error: null,
      },
      diffs: [],
      iterations: boardPushes,
      pullDiffs,
      pushRead: {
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
      },
      threads: [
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
      ],
    },
  },
  {
    board: "PRD-Iterations",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: /^Iterations · / }).click();
      await p.getByRole("region", { name: "Files changed" }).getByText("src/payments/retryPolicy.ts").waitFor();
    },
    data: {
      review: reviewSession,
      past,
      sessions,
      waiting: [],
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: [reviewedPull, ...pulls.slice(1)],
        failures: [],
        error: null,
      },
      diffs: [],
      pullDiffs,
      pushRead: {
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
      },
      iterations: boardPushes,
    },
  },
  {
    board: "PRD-Overview",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: "Overview" }).click();
      await p.locator(".kd-tour-code .kd-code").first().waitFor();
    },
    data: {
      past,
      sessions,
      waiting: [],
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: [walkedPull, ...pulls.slice(1)],
        failures: [],
        error: null,
      },
      diffs: [],
      pullDiffs: walkedDiffs,
    },
  },
  {
    board: "V-History",
    keys: ["Meta+y"],
    open: (p) => p.getByText("Regenerate the docs screenshots for the new theme.").waitFor(),
    data: {
      past: historyPast,
      sessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      preview: {
        first: "Regenerate the docs **screenshots** for the new theme.",
        recent: [{ role: "assistant", text: "Regenerated every image in `docs/images` with the Mocka theme." }],
      },
    },
  },
  {
    board: "I-History",
    keys: ["Meta+y"],
    open: async (p) => {
      await p.getByText(/^Plans/).click();
      // The board previews the handoff from phase 2 to 3.
      await p.getByRole("button", { name: /Handoff 2 → 3/ }).click();
      await p.getByText("Next: phase 3").waitFor();
    },
    data: {
      past: [...planPast, ...historyPast],
      sessions: phaseSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      pastPlans: [pastPlan],
    },
  },
  {
    board: "V-Keys",
    // The board draws the sheet over the Account header session; Esc first leaves its message box.
    keys: ["Meta+3", "Escape", "?"],
    open: (p) => p.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor(),
    data: { past, sessions, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "I-Phase",
    keys: ["Meta+1"],
    open: planShows,
    data: {
      past,
      sessions: phaseSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [phaseHello] },
      plans: { "1": phasePlan },
      phasesDone: { "1": phaseDone },
    },
  },
  {
    board: "I-Plan",
    keys: ["Meta+1"],
    open: planShows,
    data: {
      past,
      sessions: phaseSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [planHello] },
      plans: { "1": underWay },
    },
  },
  {
    board: "I-Handoff",
    keys: ["Meta+1", "Meta+Shift+h"],
    open: async (p) => {
      await p.getByRole("textbox", { name: "Next steps" }).waitFor();
      await planShows(p);
    },
    data: {
      past,
      sessions: phaseSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [phaseHello] },
      plans: { "1": phasePlan },
      handoff,
    },
  },
  {
    board: "I-Next",
    keys: ["Meta+1"],
    // The board shows an answer from phase 2 under the chat, so ask it the board's question.
    open: async (p) => {
      await p.getByRole("button", { name: "Ask phase 2" }).click();
      await p.getByLabel("Question for phase 2").fill("Which error kinds can confirm() throw?");
      await p.getByRole("button", { name: "Ask", exact: true }).click();
      await p.getByRole("button", { name: "Add to this chat" }).waitFor();
      await planShows(p);
    },
    data: {
      past,
      sessions: nextSessions,
      answer: "Three: card_declined, requires_action and network. Only network is retried.",
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [nextHello] },
      plans: { "1": { ...phasePlan, current: 3 }, "5": phasePlan },
    },
  },
  {
    board: "CT-wide",
    keys: ["Meta+1"],
    open: (p) => p.getByText("Stripe amounts are untouched.").waitFor(),
    data: {
      past,
      sessions: cartSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, false)] },
    },
  },
  {
    board: "CT-open",
    keys: ["Meta+1"],
    open: (p) => p.getByRole("region", { name: "Surface stage" }).getByText("279.92").first().waitFor(),
    data: {
      past,
      sessions: cartSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, false), receipts] },
    },
  },
  {
    board: "V-Review",
    // Account header, the board's session, then its Review tab.
    keys: ["Meta+3", "Meta+Shift+r"],
    open: (p) => p.getByRole("article", { name: "src/settings/AccountPage.tsx" }).locator(".kd-code").first().waitFor(),
    data: { past, sessions, waiting: [], inbox: { state: "signed-out" }, diffs },
  },
  {
    board: "F-Author",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByText("Amount gets clipped at 1280px with the new column.").waitFor();
      // The cards and the reviewers stand out on the page (#1730's D10).
      const ground = (of: string) =>
        p
          .locator(of)
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await ground(".kd-yours-card")).toBe(await ground(".kd-yours-side"));
      expect(await ground(".kd-yours-card")).not.toBe(await ground(".kd-yours"));
    },
    data: authorData,
  },
  {
    board: "F-Author-files",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByRole("tab", { name: /^Files/ }).click();
      await p
        .getByRole("article", { name: "src/payments/PaymentRetryWorker.ts" })
        .locator(".kd-code")
        .first()
        .waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...authorData, pullDiffs },
  },
  {
    board: "F-Empty-Start",
    keys: ["Meta+1"],
    open: (p) => p.getByRole("button", { name: "Start again" }).waitFor(),
    data: {
      past,
      sessions: quiet,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          {
            ...phaseHello,
            context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
            auth: "failed",
            authError: "Claude Code exited before it was ready.",
            messages: [],
          },
        ],
      },
    },
  },
];

/** The Settings boards, each in the modes the canvas draws it: each opens its section of the Settings page. */
const SETTINGS_BOARDS = [
  { board: "SE-settings", section: "Appearance", mode: "mocha" },
  { board: "SE-settings", section: "Appearance", mode: "latte" },
  { board: "SE-code", section: "Code and diffs", mode: "mocha" },
  { board: "SE-code", section: "Code and diffs", mode: "latte" },
  { board: "F-Set-General", section: "General", mode: "mocha" },
  { board: "Settings", section: "Appearance", mode: "mocha" },
  { board: "Settings", section: "Appearance", mode: "latte" },
  { board: "K-settings", section: "Vim", mode: "mocha" },
  { board: "K-settings", section: "Vim", mode: "latte" },
  // The canvas draws Sessions in Latte only.
  { board: "F-Set-Sessions", section: "Sessions", mode: "latte" },
] as const;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4176, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("the boards beside the build in %s", (mode, colorScheme) => {
  // Side by side: each board has its own page, and one at a time they take over 6 minutes.
  it.concurrent.each(BOARDS)(
    "writes $board beside its board",
    async ({ board, keys, open, data }) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        // Their boards tell the time in 24 hours.
        ...(/^C[OL]-/.test(board) ? { locale: "en-GB" } : {}),
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      // The CO and CL boards were drawn with a wider sidebar than the usual one, and some of them a while after the
      // window opened.
      if (/^C[OL]-/.test(board)) {
        await page.clock.install({ time: OPENED_AT[board] ?? clockAt(8, 41) });
        await page.addInitScript(() => {
          localStorage.setItem("moonvane.size.sidebar", "256");
          // The overview's share of the session on the boards.
          localStorage.setItem("moonvane.size.stage", "34");
        });
      }
      await page.addInitScript(installBridge, withEntries(data));
      await page.goto(url);
      await windowReady(page);
      for (const key of keys) await page.keyboard.press(key);
      await open(page);
      // The strip over a coordinator is loaded with the first one, and is empty until then.
      if (board.startsWith("CO-")) await page.locator(".kd-plan-strip:empty").waitFor({ state: "detached" });
      // Each pane scrolls on its own: the page itself never scrolls past the window's bottom edge.
      const scrolled = await page.evaluate(() => {
        const root = document.documentElement;
        root.scrollTop = root.scrollHeight;
        return root.scrollTop;
      });
      expect(scrolled).toBe(0);
      // The build alone too: `npm run docs:screenshots` takes the guide's pictures from here.
      expect(await brokenLabels(page)).toEqual([]);
      const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
      const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
      await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`));
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

// One board file holds both modes, each the chat alone at 700×784, so the build's chat takes that size.
describe("the empty session beside its board", () => {
  it.each([
    ["mocha", "dark", 0],
    ["latte", "light", 724],
  ] as const)(
    "writes CT-state-empty in %s",
    async (mode, colorScheme, left) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, {
        past,
        sessions: cartSessions,
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [{ ...cartHello(now, false), messages: [] }] },
        folder: cartFolder(now),
      } satisfies BridgeData);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await page.getByRole("button", { name: "Continue Cart total rounding" }).waitFor();
      await page.addStyleTag({ content: ".kd-column { flex: none; width: 700px; height: 784px; }" });
      const build = await page.locator(".kd-column").screenshot();
      const src = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
      const render = src(readFileSync(resolve(boards, "CT-state-empty.png")));
      await page.setContent(`<body style="margin:0;background:#333;color:#fff;font:600 16px system-ui">
        <div style="display:flex;gap:24px">
          <figure style="margin:0"><figcaption style="padding:12px">MOCKUP · CT-state-empty · ${mode}</figcaption>
            <div style="width:700px;height:784px;background:url(${render}) -${left}px 0"></div></figure>
          <figure style="margin:0"><figcaption style="padding:12px">BUILD · CT-state-empty · ${mode}</figcaption>
            <img src="${src(build)}" width="700" height="784"></figure>
        </div></body>`);
      await page.screenshot({ path: resolve(out, `CT-state-empty-${mode}.png`) });
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

const receiptsQuestion: Card = {
  id: "c",
  kind: "question",
  questions: [
    {
      question: "What should happen to receipts you already sent?",
      header: "Old receipts",
      multiSelect: false,
      options: [
        { label: "Leave them", description: "They keep the amounts the customer saw." },
        { label: "Correct on resend", description: "Sending one again uses the new rounding." },
        { label: "Correct them all", description: "A script rewrites 1,204 stored receipts." },
      ],
    },
  ],
};
const buildApproval: Card = {
  id: "c",
  kind: "approval",
  tool: "Bash",
  detail: "rm -rf .next && npm run build",
  rule: "Bash(npm run build:*)",
};
const receiptsDone: PhaseDone = {
  phase: 2,
  name: "Receipts",
  plan: null,
  file: "docs/plan.md",
  ticked: true,
  tests: { command: "npm test", result: "passed" as const, count: 212, at: now - 60_000 },
  uncommitted: 0,
  pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
  tokens: 612_000,
};
interface ChatState {
  state: string;
  said: unknown;
  open: (page: Page) => Promise<void>;
  waiting?: Waiting[];
  phasesDone?: Record<string, PhaseDone>;
}

// These boards are the chat alone, 700 wide, Mocha beside Latte. The narrow build has no board of its own.
describe("the chat's states beside their boards", () => {
  it.each([
    {
      state: "working",
      said: cartHello(now, true),
      open: (p: Page) => p.getByRole("button", { name: /^Stop ?Esc/ }).waitFor(),
    },
    {
      state: "question",
      said: { ...cartHello(now, true), cards: [receiptsQuestion] },
      waiting: [{ sessionId: "1", since: now - 2 * 60_000, card: receiptsQuestion }],
      open: (p: Page) => p.getByText("Claude has a question").first().waitFor(),
    },
    {
      state: "approval",
      said: { ...cartHello(now, true), cards: [buildApproval] },
      waiting: [{ sessionId: "1", since: now - 5 * 60_000, card: buildApproval }],
      open: (p: Page) => p.getByText("Approve Bash?").first().waitFor(),
    },
    {
      state: "queued",
      said: cartHello(now, true),
      open: async (p: Page) => {
        const box = p.getByRole("textbox", { name: "Message Claude" });
        await box.fill("Check gift cards too, they skip the cart.");
        await box.press("Enter");
        await p.getByRole("button", { name: "Send now" }).waitFor();
      },
    },
    {
      state: "phase",
      said: cartPhaseHello(now),
      phasesDone: { "1": receiptsDone },
      open: (p: Page) => p.getByRole("button", { name: /^Write the handoff/ }).waitFor(),
    },
    {
      state: "plan-done",
      said: cartPhaseHello(now),
      phasesDone: { "1": { ...receiptsDone, plan: "Receipts by email" } },
      open: (p: Page) => p.getByRole("button", { name: /^Review the changes/ }).waitFor(),
    },
    { state: "error", said: endedHello(now, "error"), open: (p: Page) => p.getByText("Ended with an error").waitFor() },
    { state: "stopped", said: endedHello(now, "stopped"), open: (p: Page) => p.getByText("You stopped it").waitFor() },
    {
      // Claude finishes while an older turn is open and in view.
      state: "scrolled",
      said: scrolledHello(now, true),
      open: async (p: Page) => {
        await p.addStyleTag({ content: ".kd-column { flex: none; width: 700px; height: 784px; }" });
        const older = p.getByRole("button", { name: /^Do shipping and discounts/ });
        await older.click();
        await p.locator(".kd-chat").evaluate((log) => log.scrollTo(0, 80));
        await p.evaluate(`window.say(${JSON.stringify(scrolledHello(now, false))})`);
        await p.getByRole("button", { name: "Jump to latest" }).waitFor();
      },
    },
  ] as ChatState[])(
    "writes CT-state-$state",
    async ({ state, said, open, waiting = [], phasesDone = {} }) => {
      const page = await browser.newPage({
        // The boards write the time as 16:44.
        locale: "en-GB",
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const data: BridgeData = {
        past,
        sessions: cartSessions,
        waiting,
        phasesDone,
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [said] },
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await open(page);
      const shots: Buffer[] = [];
      for (const width of [700, 448]) {
        await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: 784px; }` });
        for (const mode of ["mocha", "latte"] as const) {
          await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
          shots.push(await page.locator(".kd-column").screenshot());
        }
      }
      const img = (png: Buffer) => `<img src="data:image/png;base64,${png.toString("base64")}">`;
      const row = (title: string, images: string) =>
        `<h1 style="font-size:24px;margin:12px">${title}</h1><div style="display:flex;gap:24px">${images}</div>`;
      const board = readFileSync(resolve(boards, `CT-state-${state}.png`));
      const built = shots.map(img);
      await page.setContent(`<body style="margin:0;background:#333;color:#fff;font:600 24px system-ui">
        ${row(`MOCKUP · ${state}`, img(board))}${row("BUILD", built.slice(0, 2).join(""))}
        ${row("BUILD, narrow", built.slice(2).join(""))}</body>`);
      await page.screenshot({ path: resolve(out, `CT-state-${state}.png`), fullPage: true });
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

// The canvas draws the session menu in Mocha only: Latte's build is written alone, for the PR's side-by-side.
describe("the session menu beside its board", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "writes V-Menu in %s",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, {
        past,
        sessions,
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "3": [menuHello] },
      } satisfies BridgeData);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+3");
      await page.getByRole("button", { name: /Model, effort and mode/ }).click();
      await page.getByRole("button", { name: /^Back to CLI/ }).waitFor();
      const build = await page.screenshot({ path: resolve(out, "build", `V-Menu-${mode}.png`) });
      if (mode === "mocha") {
        const render = readFileSync(resolve(boards, "V-Menu-mocha.png"));
        await sideBySide(page, "V-Menu · mocha", render, build, resolve(out, "V-Menu-mocha.png"));
      }
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

// The Overview's board is 1440 wide; on an ultrawide screen it lays itself out in columns, which has no board render.
describe("the Overview on an ultrawide screen", () => {
  it.each(["dark", "light"] as const)(
    "opens every step in three columns (%s)",
    async (colorScheme) => {
      const overview = BOARDS.find((b) => b.board === "PRD-Overview");
      if (!overview) throw new Error("No PRD-Overview board to take the data from");
      const page = await browser.newPage({
        viewport: { width: 3440, height: 1440 },
        colorScheme,
        reducedMotion: "reduce",
      });
      await page.addInitScript(installBridge, overview.data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Control+Shift+p");
      await overview.open(page);
      const boxes = await page
        .locator(".kd-tour-part")
        .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().left));
      expect(boxes).toHaveLength(6);
      expect(new Set(boxes).size).toBe(3);
      await page.screenshot({ path: resolve(out, "build", `PRD-Overview-ultrawide-${colorScheme}.png`) });
      await page.close();
    },
    60_000,
  );
});

describe("the Overview's structure", () => {
  it.each([
    { width: 1440, beside: true, tabRows: 1 },
    { width: 900, beside: false, tabRows: 2 },
  ])(
    "shows a long title whole, and each part's name where there is room, at $width",
    async ({ width, beside, tabRows }) => {
      const overview = BOARDS.find((b) => b.board === "PRD-Overview");
      if (overview?.data.inbox?.state !== "synced") throw new Error("No PRD-Overview board to take the data from");
      const title =
        "Checkout: retry failed card payments when the bank says no for a reason that passes, and tell the customer what happens next";
      const [first, ...rest] = overview.data.inbox.pulls;
      if (!first) throw new Error("The PRD-Overview board has no pull request");
      const inbox = { ...overview.data.inbox, pulls: [{ ...first, title }, ...rest] };
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      await page.addInitScript(installBridge, { ...overview.data, inbox });
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Control+Shift+p");
      await overview.open(page);
      const heading = page.locator(".kd-overview-title h2");
      expect(await heading.textContent()).toBe(title);
      expect(await heading.evaluate((h) => h.scrollWidth <= h.clientWidth && h.scrollHeight <= h.clientHeight)).toBe(
        true,
      );
      const parts = await page.locator(".kd-overview-part").evaluateAll((all) =>
        all.map((part) => {
          const [name, held] = [...part.children].map((c) => c.getBoundingClientRect());
          return name !== undefined && held !== undefined && held.left >= name.right;
        }),
      );
      expect(parts).toEqual(Array(9).fill(beside));
      // The way back and the tabs share a row until there is no room for both.
      const tops = await page
        .locator(".kd-pull-head")
        .evaluate((head) => ["button", "[role=tab]"].map((s) => head.querySelector(s)?.getBoundingClientRect()));
      const [back, tab] = tops;
      if (!back || !tab) throw new Error("No way back or tabs in the head");
      expect(tab.top >= back.bottom ? 2 : 1).toBe(tabRows);
      await page.close();
    },
    60_000,
  );
});

// The canvas draws the narrow review in Mocha only, as a 900×680 window at 60,40 on its 1440×900 board.
describe("the narrow review beside its board", () => {
  it("writes F-Narrow-pr beside its board", async () => {
    const review = BOARDS.find((b) => b.board === "V-PR");
    if (!review) throw new Error("No V-PR board to take the review's data from");
    const page = await browser.newPage({
      viewport: { width: 900, height: 680 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installBridge, review.data);
    await page.goto(url);
    await windowReady(page);
    for (const key of review.keys) await page.keyboard.press(key);
    await review.open(page);
    const shot = await page.screenshot({ path: resolve(out, "build", "F-Narrow-pr-mocha.png") });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setContent(`<body style="margin:0;background:#11111b">
      <img src="data:image/png;base64,${shot.toString("base64")}" style="position:absolute;left:60px;top:40px"></body>`);
    const build = await page.screenshot();
    const render = readFileSync(resolve(boards, "F-Narrow-pr-mocha.png"));
    await sideBySide(page, "F-Narrow-pr · mocha", render, build, resolve(out, "F-Narrow-pr-mocha.png"));
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);
});

// The canvas draws the list's other widths in one theme each.
describe("an open pull request at other widths beside its board", () => {
  it.each([
    { board: "PL-list-narrow", from: "PL-list", mode: "latte", width: 900, height: 1000 },
    { board: "PL-list-ultrawide", from: "PL-list", mode: "mocha", width: 3440, height: 1440 },
    { board: "PL-own-narrow", from: "PL-own", mode: "latte", width: 900, height: 1000 },
    { board: "PL-own-ultrawide", from: "PL-own", mode: "mocha", width: 3440, height: 1440 },
    { board: "PL-missing-narrow", from: "PL-missing", mode: "latte", width: 900, height: 1000 },
    { board: "PL-missing-ultrawide", from: "PL-missing", mode: "mocha", width: 3440, height: 1440 },
    { board: "PL-view-narrow", from: "PL-view", mode: "latte", width: 900, height: 1000 },
    { board: "PL-view-ultrawide", from: "PL-view", mode: "mocha", width: 3440, height: 1440 },
  ] as const)(
    "writes $board in $mode",
    async ({ board, from, mode, width, height }) => {
      const wide = BOARDS.find((b) => b.board === from);
      if (!wide) throw new Error(`No ${from} board to take the list from`);
      const page = await browser.newPage({
        viewport: { width, height },
        colorScheme: mode === "mocha" ? "dark" : "light",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      await page.addInitScript(installBridge, wide.data);
      await page.goto(url);
      await windowReady(page);
      for (const key of wide.keys) await page.keyboard.press(key);
      await wide.open(page);
      // Beside the list where there is room, else under its row.
      const panel = page.locator(".kd-pull-panel");
      await (width > 2000 ? panel : page.locator(".kd-list-body")).waitFor();
      if (board === "PL-list-ultrawide") await expect.poll(() => panel.locator(".kd-tour-code").count()).toBe(3);
      expect([await panel.count(), await page.locator(".kd-list-body").count()]).toEqual(
        width > 2000 ? [1, 0] : [0, 1],
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(await brokenLabels(page)).toEqual([]);
      const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
      const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
      await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`), width, height);
      await page.close();
    },
    60_000,
  );
});

describe("a narrow window beside its board", () => {
  it.each([
    { board: "CT-narrow", from: "CT-open", mode: "mocha", colorScheme: "dark" },
    { board: "CT-narrow", from: "CT-open", mode: "latte", colorScheme: "light" },
    { board: "PN-narrow", from: "PN-draft", mode: "mocha", colorScheme: "dark" },
    { board: "PN-narrow", from: "PN-draft", mode: "latte", colorScheme: "light" },
  ] as const)(
    "writes $board in $mode",
    async ({ board, from, mode, colorScheme }) => {
      const wide = BOARDS.find((b) => b.board === from);
      if (!wide) throw new Error(`No ${from} board to take the data from`);
      const page = await browser.newPage({
        viewport: { width: 900, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, wide.data);
      await page.goto(url);
      await windowReady(page);
      for (const key of wide.keys) await page.keyboard.press(key);
      await wide.open(page);
      expect(await brokenLabels(page)).toEqual([]);
      const build = await page.screenshot();
      const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
      await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`), 900);
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

describe("a session's dividers", () => {
  /** The board whose data shows the panel, and how narrow and wide its divider makes it in a 1200px session. */
  const CASES = [
    {
      id: "stage",
      board: "CT-open",
      divider: /Resize surface stage/,
      part: ".kd-session-stage-pane",
      sizes: [336, 900],
    },
    { id: "plan", board: "I-Phase", divider: /Resize plan/, part: ".kd-plan-pane", sizes: [420, 920] },
  ];
  it.each(CASES.flatMap((c) => (["mocha", "latte"] as const).map((mode) => ({ ...c, mode }))))(
    "drags the $id to both ends of its range in $mode, inside the window, and keeps it after a reload",
    async ({ id, board, divider, part, sizes, mode }) => {
      const from = BOARDS.find((b) => b.board === board);
      if (!from) throw new Error(`No ${board} board to take the data from`);
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: mode === "mocha" ? "dark" : "light",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, from.data);
      const show = async () => {
        await page.goto(url);
        await windowReady(page);
        for (const key of from.keys) await page.keyboard.press(key);
        await from.open(page);
      };
      await show();
      const handle = page.getByRole("separator", { name: divider });
      const box = () => page.locator(part).boundingBox();
      const usual = await box();
      for (const [size, to, width] of [
        ["narrow", 1430, sizes[0]],
        ["wide", 250, sizes[1]],
      ] as const) {
        const at = await handle.boundingBox();
        if (!at) throw new Error("The divider isn't drawn");
        await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
        await page.mouse.down();
        await page.mouse.move(to, at.y + at.height / 2, { steps: 4 });
        await page.screenshot({ path: resolve(out, `RZ-${id}-${size}-${mode}.png`) });
        await page.mouse.up();
        const drawn = await box();
        expect(drawn?.width).toBeCloseTo(width ?? Number.NaN, 0);
        expect((drawn?.x ?? 0) + (drawn?.width ?? 0)).toBeCloseTo(1440, 0);
      }
      await show();
      expect((await box())?.width).toBeCloseTo(sizes[1] ?? Number.NaN, 0);
      await handle.dblclick();
      expect(await box()).toEqual(usual);
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

describe("what is maximized", () => {
  /** The board whose data shows it, how many chats it shows, its Maximize button, what then fills, and the box it fills. */
  const CASES = [
    {
      ...{ board: "Workspace", chats: 3, button: "Maximize the webhooks pane" },
      ...{ part: ".kd-workspace-pane", all: ".kd-window-body" },
    },
    {
      ...{ board: "CT-open", chats: 1, button: "Maximize" },
      ...{ part: ".kd-session-stage-pane", all: ".kd-session-view" },
    },
    { board: "I-Phase", chats: 1, button: "Maximize", part: ".kd-plan-pane", all: ".kd-window-body" },
  ];
  it.each(CASES.flatMap((c) => (["mocha", "latte"] as const).map((mode) => ({ ...c, mode }))))(
    "fills with $part in $mode, and gives the rest its place back on Esc",
    async ({ board, chats, button, part, all, mode }) => {
      const from = BOARDS.find((b) => b.board === board);
      if (!from) throw new Error(`No ${board} board to take the data from`);
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: mode === "mocha" ? "dark" : "light",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, from.data);
      await page.goto(url);
      await windowReady(page);
      for (const key of from.keys) await page.keyboard.press(key);
      await from.open(page);
      const boxes = () =>
        page.locator(`:is(${part}, .kd-session-chat, .kd-workspace-divider):visible`).evaluateAll((els) =>
          els.map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x, y, width, height];
          }),
        );
      // Each session draws its chat on its own, some after the window is ready.
      await expect.poll(() => page.locator(".kd-session-chat:visible").count(), { timeout: 10_000 }).toBe(chats);
      const before = await boxes();
      await page.getByRole("button", { name: button, exact: true }).click();
      await page.screenshot({ path: resolve(out, "build", `maximized-${board}-${mode}.png`) });
      const width = async (at: string) => (await page.locator(`${at}:visible`).first().boundingBox())?.width ?? 0;
      // A pane keeps its gap to the stage's edge.
      expect((await width(all)) - (await width(part))).toBeLessThanOrEqual(8);
      await page.keyboard.press("Escape");
      expect(await boxes()).toEqual(before);
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

describe("the Settings boards beside the build", () => {
  it.each(SETTINGS_BOARDS)(
    "writes $board beside its board",
    async ({ board, section, mode }) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: mode === "mocha" ? "dark" : "light",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await showSettings(page, url, section);
      if (section === "Code and diffs") await page.locator(".kd-settings-code .kd-code").first().waitFor();
      expect(await brokenLabels(page)).toEqual([]);
      const build = await page.screenshot();
      const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
      await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`));
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

describe("the sidebar's Settings entry beside its board", () => {
  it.each(["mocha", "latte"] as const)("writes SE-entry in %s", async (mode) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: mode === "mocha" ? "dark" : "light",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(installBridge, railData(10));
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+3");
    await page.locator('.kd-session[aria-current="true"]').waitFor();
    const build = await page.screenshot();
    const render = readFileSync(resolve(boards, `SE-entry-${mode}.png`));
    await sideBySide(page, `SE-entry · ${mode}`, render, build, resolve(out, `SE-entry-${mode}.png`));
    await page.close();
  });
});

const MOCHA_BOARDS: { board: string; keys: string[]; open: (page: Page) => Promise<void>; data: BridgeData }[] = [
  {
    board: "New-session-folders",
    keys: ["Meta+n", "Meta+o"],
    open: (p) => p.getByRole("menuitem", { name: /^docs-site/ }).waitFor(),
    data: newSession,
  },
  {
    board: "First-run",
    keys: [],
    open: (p) => p.getByRole("heading", { name: "What should Claude work on?" }).waitFor(),
    data: { past: [], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    // The close-up of your side: only its left column is the chat's.
    board: "CT-yours",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("After is right. Ship it.").waitFor();
      for (const older of await p.locator(".kd-fold").all()) await older.click();
      await p.getByText("Fix it properly now.").hover();
    },
    data: {
      past,
      sessions: cartSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [yoursHello()] },
    },
  },
  {
    board: "G-Needs",
    keys: ["Meta+0"],
    open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor(),
    data: {
      past,
      sessions,
      waiting: [
        {
          sessionId: "2",
          since: now - 4 * 60_000,
          card: {
            kind: "surface",
            id: "s1",
            title: "Why the retry fails",
            slot: "stage",
            asker: "Subagent · Explore payments",
            confidence: "low",
            recommended: null,
            choices: [],
            multi: false,
            openedAt: now - 4 * 60_000,
          },
        },
        {
          sessionId: "3",
          since: now - 11 * 60_000,
          card: {
            kind: "surface",
            id: "s2",
            title: "Account header",
            slot: "stage",
            asker: "Main",
            confidence: "medium",
            recommended: null,
            choices: [],
            multi: false,
            openedAt: now - 11 * 60_000,
          },
        },
        {
          sessionId: "1",
          since: now - 2 * 60_000,
          card: {
            kind: "question",
            id: "q1",
            questions: [
              {
                question: "Which session list layout should we use?",
                header: "Layout",
                multiSelect: false,
                options: [
                  { label: "Grouped", description: "Group waiting sessions at top", preview: "Grouped" },
                  { label: "Flat", description: "Sort all sessions by recent", preview: "Flat" },
                ],
              },
            ],
          },
        },
      ],
      inbox: { state: "signed-out" },
      diffs: [],
    },
  },
  {
    board: "V-Trust",
    keys: ["Meta+1"],
    open: (p) => p.getByRole("region", { name: "Load this folder's settings?" }).waitFor(),
    data: {
      past,
      sessions: quiet,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          {
            ...phaseHello,
            context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
            auth: "starting",
            cards: [
              {
                id: "t1",
                kind: "trust",
                cwd: "/Users/me/work/shop-web",
                settings: {
                  files: [".claude/settings.json", "CLAUDE.md"],
                  hooks: [
                    { event: "After edits", matcher: null, command: "npm run lint" },
                    { event: "Before Bash", matcher: null, command: "./scripts/guard.sh" },
                  ],
                  mcpServers: [{ name: "playwright", run: "npx @playwright/mcp" }],
                  unreadable: [],
                },
              },
            ],
          },
        ],
      },
    },
  },
];

describe("the mocha-only boards beside the build", () => {
  it.each(MOCHA_BOARDS)(
    "writes $board beside its board",
    async ({ board, keys, open, data }) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, withEntries(data));
      await page.goto(url);
      await windowReady(page);
      for (const key of keys) await page.keyboard.press(key);
      await open(page);
      expect(await brokenLabels(page)).toEqual([]);
      const build = await page.screenshot({ path: resolve(out, "build", `${board}-mocha.png`) });
      const render = readFileSync(resolve(boards, `${board}-mocha.png`));
      await sideBySide(page, `${board} · mocha`, render, build, resolve(out, `${board}-mocha.png`));
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});
