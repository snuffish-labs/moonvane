import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { type Card, EMPTY_USAGE } from "@moonvane/core/protocol";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { PhaseDone } from "../../src/main/plans/phase-checks.js";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import {
  cartChecklist,
  cartFolder,
  cartHello,
  phaseHello as cartPhaseHello,
  emailHello,
  endedHello,
  mcpServers,
  removedHello,
  SHOP_FILES,
  scrolledHello,
  yoursHello,
} from "../../src/renderer/example/cart.js";
import { contextOf } from "../../src/renderer/example/context-data.js";
import { imageHello, imagesHello, namedImages } from "../../src/renderer/example/images-data.js";
import { longHello } from "../../src/renderer/example/long-turn.js";
import {
  emailPlan,
  handoff,
  nextHello,
  nextSessions,
  openPlans,
  PLAN_GOAL,
  phaseDone,
  phaseHello,
  phasePlan,
  phaseSessions,
  planChange,
  planDraft,
  planHello,
  underWay,
} from "../../src/renderer/example/plans-data.js";
import { pull } from "../../src/renderer/example/pull-review-data.js";
import { SLASH_COMMANDS } from "../../src/renderer/example/slash-commands.js";
import { SURFACE_EVENTS } from "../../src/renderer/session/surface-store.js";
import type { Waiting } from "../../src/shared/cards.js";
import type { FilesSince } from "../../src/shared/rewind-files.js";
import { agentsHello } from "./agents-board.js";
import {
  type Board,
  boards,
  browser,
  builtWindow,
  out,
  url,
  writesBesideBoards,
  writesBesideMochaBoards,
} from "./compare-boards.js";
import {
  everyModel,
  HOUR,
  inboxOf,
  lastLine,
  newSession,
  now,
  past,
  quiet,
  sessions,
  whereMenu,
} from "./compare-data.js";
import { brokenLabels } from "./labels.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** A session's chat, and the stage, plan and panes around it, beside their boards, part of `npm run compare`. */
builtWindow(4475);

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

/** The context before the first message: what Claude Code loads, and a little it adds. */
function emptyContext() {
  const { parts, ...context } = contextOf(31_000, 967_000);
  const conversation = { tokens: 2400, claude: 0, yours: 0, results: 0, tools: [] };
  return { ...context, parts: { ...parts, conversation } };
}

/** The CT boards' sessions: the one whose chat they draw first. */
const cartSessions: SessionInfo[] = [
  { title: "Cart total rounding", cwd: "/Users/me/work/shop-web" },
  { title: "Fix sheet height", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Search filters", cwd: "/Users/me/work/shop-web" },
  { title: "Docs screenshots", cwd: "/Users/me/Projects/moonvane" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - HOUR }));

/** The session alone, with nothing waiting beside it. */
const cartWide = (hello: object): BridgeData => ({
  ...{ past, sessions: cartSessions, waiting: [], inbox: { state: "signed-out" }, diffs: [], said: { "1": [hello] } },
});

/** What changed since the newest message of the cart's session, one of them also by you. */
const changedSince: FilesSince = {
  files: [
    { path: "src/vat.ts", status: "modified", added: 18, removed: 0, binary: false, outside: false },
    { path: "src/total.ts", status: "modified", added: 2, removed: 2, binary: false, outside: false },
    { path: "src/email.tsx", status: "modified", added: 7, removed: 7, binary: false, outside: true },
    { path: "src/RefundSummary.tsx", status: "modified", added: 5, removed: 3, binary: false, outside: false },
    { path: "src/vat.test.ts", status: "added", added: 41, removed: 0, binary: false, outside: false },
  ],
  seen: "tree",
};

/** What Account header's vc says on connecting, for the ST boards: every model Claude Code lists, high effort and Ask. */
const menuHello = {
  ...phaseHello,
  context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
  threadId: "account-header",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Map every place the account page reads user data." }] },
    { id: "m1", role: "assistant", parts: [{ type: "text", content: "Splitting this three ways so it goes faster." }] },
  ],
  settings: {
    model: "sonnet",
    effort: "high",
    mode: "default",
    models: everyModel,
  },
  usage: { ...phaseHello.usage, context: contextOf(410_000) },
};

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

/** The session the *Run a phase* boards run phase 3 in, beside home's others. */
const emailSessions: SessionInfo[] = [
  {
    ...{ id: "1", title: "Order email total", cwd: "/Users/me/work/shop-web" },
    ...{ state: "running", startedAt: now - 3 * HOUR },
  },
  ...(newSession.sessions?.slice(1) ?? []),
];

/** The plan reaches the window a moment after the session does. */
const planShows = (p: Page) => p.locator(".kd-plan-pane").waitFor();

/** What the session menu's button says on the MC boards. */
const MC_SETTINGS = {
  ...{ model: null, effort: "high", mode: null, readOnly: false },
  models: [{ value: "default", displayName: "Opus 5.6", description: "", resolvedModel: null, efforts: ["high"] }],
};

const MC_USAGE = {
  ...{ costUsd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, turns: 2, lastTurnMs: null },
  ...{ rateLimits: [], model: "x", context: { tokens: 70_000, max: 1_000_000, percent: 7, autoCompact: 800_000 } },
};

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

/** Four questions in one, of which the board shows the second. */
const testsQuestion: Card = {
  id: "c",
  kind: "question",
  questions: [
    {
      question: "Which part should I start with?",
      header: "Start",
      multiSelect: false,
      options: [
        { label: "Cart", description: "The totals first, then what reads them." },
        { label: "Receipts", description: "What the customer sees first." },
      ],
    },
    {
      question: "Which of these tests should I fix along the way?",
      header: "Tests",
      multiSelect: true,
      options: [
        { label: "Rounding on gift cards", description: "Fails when a card covers part of the order." },
        { label: "Receipt by email", description: "Times out now and then when the machine is busy." },
        { label: "Discount codes", description: "Passes alone, fails after the cart's tests." },
        { label: "Shipping to Norway", description: "Uses a rate that changed in May." },
      ],
    },
    { question: "In which order?", header: "Order", multiSelect: false, options: [] },
    { question: "When should it go out?", header: "Release", multiSelect: false, options: [] },
  ],
};

/** What Needs you holds for `CT-held`, in the board's words. */
const HELD_ANSWERS = {
  start: "The totals first, then what reads them.",
  tests: "Rounding on gift cards, Discount codes",
  order: "Leave them as they are",
  release: "All shops at once",
};

const appApproval: Card = {
  ...{ id: "card-app", kind: "approval", tool: "mcp__moonvane-other-apps__open_other_app" },
  detail: "com.mitchellh.ghostty",
  app: { id: "com.mitchellh.ghostty", name: "Ghostty", runsCommands: true },
  rule: "opening Ghostty (com.mitchellh.ghostty)",
};
const buildApproval: Card = {
  id: "c",
  kind: "approval",
  tool: "Bash",
  detail: "rm -rf .next && npm run build",
  rule: "Bash(npm run build:*)",
};

/** A call that Always would cover word for word, with the patterns to pick from. */
const queueCommand = `gh api graphql -f query='mutation { enqueuePullRequest(input: { pullRequestId: "PR_kwDO214" }) { clientMutationId } }'`;
const queueApproval: Card = {
  ...{ id: "c", kind: "approval", tool: "Bash", detail: queueCommand, rule: `${queueCommand} (on cart-rounding)` },
  exact: true,
  wider: ["gh api graphql *", "gh api *"].map((text) => ({ key: text, text })),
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

/** A session that pushed its fix to Azure DevOps, with no pull request yet (boards OP-*). */
const orderEmail: BridgeData = {
  past,
  sessions: ["Order email shows the wrong total", "Checkout: retry failed card payments"].map((title, i) => ({
    ...{ id: String(i + 1), title, cwd: "/Users/me/work/shop-web" },
    ...{ state: "running", startedAt: now - HOUR },
  })),
  waiting: [],
  inbox: inboxOf([]),
  diffs: [],
  said: { "1": [emailHello(now, false)] },
  sessionPull: {
    target: {
      ...{ host: "azure", repository: "shop-web" },
      ...{ source: "fix/order-email-total", target: "main", commits: 2 },
      ...{ title: "Add VAT once in the order email", description: "" },
    },
  },
};

/** The same session once its pull request is open. */
const orderPull = (over: Partial<InboxPull>): BridgeData => {
  const opened = pull({
    ...{ id: 482, title: "Add VAT once in the order email", group: "yours" },
    ...{ source: "fix/order-email-total", target: "main", ...over },
  });
  const { organization, repositoryId, id, draft } = opened;
  const key = { organization, repositoryId, id };
  return { ...orderEmail, inbox: inboxOf([opened]), sessionPull: { open: { key, draft } } };
};

/** Scrolls up from the end, where a session opens, to the log's top, which these boards draw. */
const scrollUp = (p: Page) => p.locator(".kd-chat:visible").evaluate((log) => log.scrollTo(0, 0));

const BOARDS: Board[] = [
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
      await p.getByRole("textbox", { name: "Next steps" }).and(p.locator(".kd-prose")).waitFor();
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
    open: async (p) => {
      await p.getByText("Stripe amounts are untouched.").waitFor();
      await scrollUp(p);
    },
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
    board: "CT-remove-asks",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Stripe amounts are untouched.").waitFor();
      await p.getByRole("button", { name: /^Write a failing test/ }).click({ button: "right" });
      await p.getByRole("menuitem", { name: "Remove this turn" }).click();
      await p.getByText("Remove this turn?").waitFor();
      await p.mouse.move(0, 0);
    },
    data: cartWide(cartHello(now, false)),
  },
  {
    board: "CT-rewind-asks",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Stripe amounts are untouched.").waitFor();
      await p.locator(".kd-msg-user").last().click({ button: "right" });
      await p.getByRole("menuitem", { name: "Rewind to here" }).click();
      await p.getByText("Put the files back too?").waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...cartWide(cartHello(now, false)), sinceMessage: changedSince },
  },
  {
    board: "CT-removed",
    keys: ["Meta+1"],
    open: (p) => p.getByRole("button", { name: "Put back" }).waitFor(),
    data: cartWide(removedHello(now)),
  },
  {
    board: "CT-open",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("region", { name: "Surface stage" }).getByText("279.92").first().waitFor();
      await scrollUp(p);
    },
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
    board: "TD-steps",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: /^All 52 steps/ }).click();
      await p.keyboard.press("n");
      await p.getByText("Step 21 of 52").waitFor();
    },
    data: {
      past,
      sessions: cartSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [longHello(now)] },
    },
  },
  {
    board: "TD-row",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "npm test -- refund" }).waitFor();
      await scrollUp(p);
      await p.getByRole("button", { name: "npm test -- refund" }).click();
      await p.getByText("Step 21 of 52").waitFor();
    },
    data: {
      past,
      sessions: cartSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [longHello(now)] },
    },
  },
  ...(
    [
      ["CT-image", imageHello],
      ["CT-images", imagesHello],
    ] as const
  ).map(([board, says]) => ({
    board,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      await p.locator(".kd-image img:visible").first().waitFor();
      await p.getByText(/^It shows only the calculator|^Under 600 px/).waitFor();
      await p.waitForTimeout(300);
    },
    data: {
      past,
      waiting: [],
      inbox: { state: "signed-out" as const },
      diffs: [],
      sessions: quiet.map((s) => ({ ...s, title: "Screenshots" })),
      said: { "1": [says(now)] },
      named: namedImages(now),
    },
  })),
  {
    board: "CT-question",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("The totals first, then what reads them.").waitFor();
      // A card that just came takes no click (UNREAD_MS).
      await p.waitForTimeout(600);
      await p.getByText("The totals first, then what reads them.").click();
      await p.getByRole("button", { name: /^Answer/ }).click();
      await p.getByText("Which of these tests should I fix along the way?").waitFor();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("None of these. Show me the failing tests first.");
    },
    data: {
      past,
      sessions: cartSessions,
      waiting: [{ sessionId: "1", since: now - 2 * 60_000, card: testsQuestion }],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: [testsQuestion] }] },
    },
  },
  {
    board: "CT-held",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("The totals first, then what reads them.").waitFor();
      await p.evaluate(
        ({ id, answers }) => window.moonvane.needsYou.hold("1", { type: "answer", id, answer: { answers } }),
        { id: testsQuestion.id, answers: HELD_ANSWERS },
      );
      await p.getByText("You answered 4 questions in Needs you").waitFor();
    },
    data: {
      past,
      sessions: cartSessions,
      waiting: [{ sessionId: "1", since: now - 2 * 60_000, card: testsQuestion }],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: [testsQuestion] }] },
    },
  },
  {
    board: "CT-approval",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Approve Bash?").first().waitFor();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Keep .next, and only build the cart.");
    },
    data: {
      past,
      sessions: cartSessions,
      waiting: [{ sessionId: "1", since: now - 5 * 60_000, card: buildApproval }],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: [buildApproval] }] },
    },
  },
  {
    board: "WR-card",
    keys: ["Meta+1"],
    open: async (p) => void (await p.getByRole("radiogroup", { name: "What Always allows" }).first().waitFor()),
    data: {
      past,
      sessions: cartSessions,
      waiting: [{ sessionId: "1", since: now - 5 * 60_000, card: queueApproval }],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: [queueApproval] }] },
    },
  },
  {
    board: "CT-app",
    keys: ["Meta+1"],
    open: async (p) => void (await p.getByText("Let Claude use Ghostty?").first().waitFor()),
    data: {
      past,
      sessions: cartSessions,
      waiting: [{ sessionId: "1", since: now - 60_000, card: appApproval }],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: [appApproval] }] },
    },
  },
  {
    board: "CT-surface",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("region", { name: "Surface stage" }).getByText("279.92").first().waitFor();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Show it for a refund first.");
    },
    data: {
      past,
      sessions: cartSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, true), receipts] },
    },
  },
  {
    board: "V-Trust-worktree",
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
            context: {
              cwd: "/Users/me/Library/Application Support/MoonVane/worktrees/shop-web-5978ec6c/fix-cart-total",
              forkOf: null,
              sessionId: null,
            },
            auth: "starting",
            cards: [
              {
                id: "t1",
                kind: "trust",
                worktreeOf: "shop-web",
                cwd: "/Users/me/Library/Application Support/MoonVane/worktrees/shop-web-5978ec6c/fix-cart-total",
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
  {
    board: "CT-files",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("region", { name: "Surface stage" }).getByText("279.92").first().waitFor();
      await p.getByRole("textbox", { name: "Message Claude" }).pressSequentially("Does @tot");
      await p.getByRole("option", { name: /RefundTotals/ }).waitFor();
    },
    data: {
      ...{ past, sessions: cartSessions, waiting: [], inbox: { state: "signed-out" }, diffs: [], files: SHOP_FILES },
      said: { "1": [cartHello(now, false), receipts] },
    },
  },
  {
    board: "CT-slash",
    keys: ["Meta+1"],
    // Past the rows that fit, to the command with the most to say.
    open: async (p) => {
      await p.getByRole("region", { name: "Surface stage" }).getByText("279.92").first().waitFor();
      await scrollUp(p);
      const box = p.getByRole("textbox", { name: "Message Claude" });
      await box.fill("/");
      const picked = p.getByRole("option", { selected: true });
      while (!(await picked.textContent())?.startsWith("/find-rounding")) await box.press("ArrowDown");
    },
    data: {
      ...{ past, sessions: cartSessions, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
      said: { "1": [{ ...cartHello(now, false), commands: SLASH_COMMANDS }, receipts] },
    },
  },
  ...(
    [
      ["CK-working", cartHello(now, true), cartChecklist(4), "4 of 8"],
      ["CK-long", cartHello(now, true), cartChecklist(11, true), "11 of 19"],
      ["CK-done", cartHello(now, false), cartChecklist(8), "8 done"],
      ["CK-stopped", endedHello(now, "stopped"), cartChecklist(4), "4 of 8"],
      ["CK-plan", agentsHello(now, false), cartChecklist(4), "4 of 8"],
    ] as const
  ).map(([board, said, checklist, shows]) => ({
    board,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      await p.locator(".kd-noted").getByText(shows).waitFor();
      if (board === "CK-working" || board === "CK-long")
        await p.locator(".kd-sidebar").getByText(`${shows} · Working`).waitFor();
      if (board === "CK-plan") await p.locator(".kd-plan-where").click();
      // The boards stand at the top of the chat, not at the end of what Claude wrote.
      await p.locator(".kd-chat").evaluate((log) => {
        log.scrollTop = 0;
      });
    },
    data: {
      ...{ past, sessions: cartSessions, waiting: [], inbox: { state: "signed-out" as const }, diffs: [] },
      ...(board === "CK-plan" && { plans: { "1": underWay } }),
      said: { "1": [{ ...said, checklist }] },
    },
  })),
  ...(["CT-aside", "CT-aside-beside"] as const).map((board) => ({
    board,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      const box = p.getByRole("textbox", { name: "Message Claude" });
      await box.fill("Which files round money today?");
      await box.press("Alt+Enter");
      await p.getByText("Claude is answering").waitFor();
      // The card is there before the question is sent.
      await p.waitForFunction(() =>
        (window as unknown as { heard: [string, { type: string }][] }).heard.some(([, { type }]) => type === "aside"),
      );
      await p.evaluate((text) => {
        const { heard, say } = window as unknown as {
          heard: [string, { type: string; id: string }][];
          say: (message: unknown, session: string) => void;
        };
        const asked = heard.findLast(([, { type }]) => type === "aside")?.[1];
        say({ type: "aside-answer", id: asked?.id, text, unfinished: false }, "1");
      }, "Four: `vat.ts`, `total.ts`, `email.tsx` and `RefundSummary.tsx`. Only `total.ts` should after this change.");
      await p.getByText("should after this change").waitFor();
      if (board === "CT-aside-beside") await p.getByRole("button", { name: "Beside the chat" }).click();
      await p.locator(".kd-chat").evaluate((log) => {
        log.scrollTop = 0;
      });
    },
    data: {
      ...{ past, sessions: cartSessions, waiting: [], inbox: { state: "signed-out" as const }, diffs: [] },
      said: { "1": [{ ...cartHello(now, true), checklist: cartChecklist(4) }] },
    },
  })),
  ...(
    [
      ["SG-agents", agentsHello(now, true), "2 work"],
      [
        "SG-open",
        agentsHello(now, false),
        "One path still rounds by itself",
        "Check that refunds use the shared lines",
      ],
      ["SG-done", agentsHello(now, false), "Found 6 places", "Find every place that shows money"],
      ["SG-empty", { ...cartHello(now, false), subagents: [] }, "No subagents in this session.", null],
    ] as const
  ).map(([board, said, shows, agent]) => ({
    board,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      // Its key is the session's, which must be there first.
      await p.getByRole("textbox", { name: "Message Claude" }).waitFor();
      await p.keyboard.press("Meta+Shift+a");
      const pane = p.getByRole("region", { name: "Subagents" });
      if (agent) await pane.getByRole("button", { name: new RegExp(`^${agent}`) }).click();
      if (board === "SG-open") await pane.getByText("Refunds read the lines").click();
      await pane.getByText(shows).first().waitFor();
      if (board === "SG-empty") await scrollUp(p);
    },
    data: {
      ...{ past, sessions: cartSessions, waiting: [], inbox: { state: "signed-out" as const }, diffs: [] },
      ...{ said: { "1": [said] }, folder: cartFolder(now) },
    },
  })),
  ...(["MC-list", "MC-add", "MC-tools"] as const).map((board) => ({
    board,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      await p.getByRole("button", { name: /^MCP 2 of 5 need you/ }).waitFor();
      await p.keyboard.press("Meta+Shift+m");
      const menu = p.getByRole("dialog", { name: "MCP servers" });
      await menu.getByText("Needs you to sign in").waitFor();
      if (board === "MC-list") return;
      if (board === "MC-add") {
        await menu.getByRole("button", { name: /^Add a server/ }).click();
        const field = p.getByRole("textbox", { name: /^Paste its address/ });
        await field.fill("https://mcp.linear.app/mcp");
        await field.blur();
        return;
      }
      await menu.getByRole("button", { name: /^playwright/ }).click();
      await p.getByText("browser_navigate", { exact: true }).waitFor();
    },
    data: {
      ...{ past, sessions: cartSessions.slice(0, 1), waiting: [], inbox: { state: "signed-out" as const }, diffs: [] },
      said: { "1": [{ ...cartHello(now, true), mcpServers: mcpServers(), settings: MC_SETTINGS, usage: MC_USAGE }] },
      folder: cartFolder(now),
    },
  })),
  ...(
    [
      ["CX-open", contextOf(67_000, 967_000), "Compact context"],
      ["CX-new", emptyContext(), "Shares are estimates"],
      ["CX-failed", { ...contextOf(67_000, 967_000), parts: { error: "Claude Code didn't answer." } }, "Try again"],
    ] as const
  ).map(([board, context, shows]) => ({
    board,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      await p.getByRole("button", { name: /^Context / }).click();
      await p.getByText(shows).waitFor();
    },
    data: {
      ...{ past, sessions: cartSessions.slice(0, 1), waiting: [], inbox: { state: "signed-out" as const }, diffs: [] },
      said: {
        "1": [
          {
            ...cartHello(now, board !== "CX-new"),
            ...(board === "CX-new" && { messages: [], subagents: [] }),
            usage: { ...EMPTY_USAGE, model: "claude-opus-5-5", context },
          },
        ],
      },
      folder: cartFolder(now),
    },
  })),
  ...(["CT-starting", "CT-starting-sent"] as const).map((board) => ({
    board,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      const box = p.getByRole("textbox", { name: "Message Claude" });
      await box.fill("Fix the failing test in the cart");
      if (board === "CT-starting-sent") {
        await box.press("Enter");
        await p.getByText("Queued, goes in when Claude Code is ready").waitFor();
      }
      // The board was drawn 3 seconds into the start.
      await p.locator(".kd-starting-time", { hasText: /^3/ }).waitFor();
    },
    data: {
      ...{ past, sessions: cartSessions.slice(0, 1), waiting: [], inbox: { state: "signed-out" as const }, diffs: [] },
      said: {
        "1": [{ ...cartHello(now, false), messages: [], subagents: [], auth: "starting", projectSettings: true }],
      },
      folder: cartFolder(now),
    },
  })),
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
writesBesideBoards(BOARDS);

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

const menuData: BridgeData = {
  ...{ past, sessions, waiting: [], diffs: [] },
  inbox: { state: "signed-out" },
  said: { "3": [menuHello] },
};
const openMenu = async (p: Page) => {
  await p.getByRole("button", { name: /Model, effort and mode/ }).click();
  await p.getByText("Opus 5.5 · high, from your settings").waitFor();
};
/** The session menu's session with another model or mode picked, which Claude Code runs as another. */
const runsAs = (model: string, id: string, settings: object): BridgeData => ({
  ...menuData,
  said: {
    "3": [
      {
        ...menuHello,
        settings: {
          ...{ ...menuHello.settings, model, effort: null, ...settings },
          models: everyModel.map((m) => (m.value === model ? { ...m, resolvedModel: id } : m)),
        },
      },
    ],
  },
});
writesBesideBoards([
  {
    board: "ST-runs-model",
    keys: ["Meta+3"],
    open: (p) => p.getByText("Claude Code runs Sonnet 5.6 now.").waitFor(),
    data: runsAs("haiku", "claude-haiku-5-5", { mode: "plan", answeredBy: "claude-sonnet-5-6" }),
  },
  {
    board: "ST-runs-mode",
    keys: ["Meta+3"],
    open: async (p) => {
      await p.getByText("Claude Code asks first now.").waitFor();
      await openMenu(p);
      await p.getByText("Runs as Ask first now.").waitFor();
    },
    data: runsAs("Haiku 4.5", "claude-haiku-4-5", { mode: "auto", runsIn: "default" }),
  },
  { board: "ST-menu", keys: ["Meta+3"], open: openMenu, data: menuData },
  {
    board: "ST-older",
    keys: ["Meta+3"],
    open: async (p) => {
      await openMenu(p);
      await p.getByRole("button", { name: /^Older models/ }).click();
      await p.getByRole("menuitemradio", { name: /Opus 4.6/ }).waitFor();
    },
    data: menuData,
  },
  {
    board: "ST-folders",
    keys: ["Meta+3"],
    open: async (p) => {
      await openMenu(p);
      await p.getByRole("button", { name: /^Works in/ }).click();
      await p.getByRole("menuitemcheckbox", { checked: true }).waitFor();
    },
    data: {
      ...menuData,
      sessions: sessions.map((s) => (s.id === "3" ? { ...s, folders: ["/Users/me/Projects/kladler"] } : s)),
    },
  },
]);

describe("a narrow window beside its board", () => {
  it.each([
    { board: "CT-narrow", from: "CT-open", mode: "mocha", colorScheme: "dark" },
    { board: "CT-narrow", from: "CT-open", mode: "latte", colorScheme: "light" },
    { board: "CT-slash-narrow", from: "CT-slash", mode: "mocha", colorScheme: "dark" },
    { board: "CT-slash-narrow", from: "CT-slash", mode: "latte", colorScheme: "light" },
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

describe("what a turn did", () => {
  it.each([
    { window: { width: 3432, height: 1300 }, box: { x: 1136, y: 290, width: 1160, height: 720 } },
    { window: { width: 1000, height: 640 }, box: { x: 32, y: 32, width: 936, height: 576 } },
  ])(
    "stands in the middle, no larger than it needs, in a window $window.width wide",
    async ({ window, box }) => {
      const from = BOARDS.find((b) => b.board === "TD-steps");
      if (!from) throw new Error("No TD-steps board to take the data from");
      const page = await browser.newPage({
        viewport: window,
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      await page.addInitScript(installBridge, from.data);
      await page.goto(url);
      await windowReady(page);
      for (const key of from.keys) await page.keyboard.press(key);
      await from.open(page);
      expect(await page.getByRole("dialog", { name: "What this turn did" }).boundingBox()).toEqual(box);
      // A step's output opened large keeps the file preview's size.
      await page.getByRole("dialog").getByRole("button", { name: /^Open/ }).first().click();
      const preview = page.getByRole("dialog", { name: "File preview" });
      expect(await preview.boundingBox()).toEqual({
        x: 32,
        y: 32,
        width: window.width - 64,
        height: window.height - 64,
      });
      await page.screenshot({ path: resolve(out, `TD-steps-open-${window.width}.png`) });
      await page.close();
    },
    60_000,
  );
});

describe("what is maximized", () => {
  /** The board whose data shows it, how many chats it shows, its Maximize button, what then fills, and the box it fills. */
  const CASES = [
    {
      ...{ board: "Workspace", chats: 3, button: /^Maximize the webhooks pane$/ },
      ...{ part: ".kd-workspace-pane", all: ".kd-window-body" },
    },
    {
      ...{ board: "CT-open", chats: 1, button: /^Maximize ?⇧⌘S$/ },
      ...{ part: ".kd-session-stage-pane", all: ".kd-session-view" },
    },
    { board: "I-Phase", chats: 1, button: /^Maximize ?⇧⌘S$/, part: ".kd-plan-pane", all: ".kd-window-body" },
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
      await page.getByRole("button", { name: button }).click();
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

writesBesideMochaBoards([
  {
    board: "OP-strip",
    keys: ["Meta+1"],
    open: (p) => p.getByRole("button", { name: "Open PR" }).waitFor(),
    data: orderEmail,
  },
  {
    board: "OP-status",
    keys: ["Meta+1"],
    open: (p) => p.getByText("2 comments to answer").waitFor(),
    data: orderPull({ toWorkThrough: 2 }),
  },
  {
    board: "OP-status-draft",
    keys: ["Meta+1"],
    open: (p) => p.getByText("Build failed").waitFor(),
    data: orderPull({
      ...{ draft: true, reviewers: [], toWorkThrough: 0 },
      checks: { build: "failed", policies: { passed: 0, required: 0 }, list: [] },
    }),
  },
  {
    board: "OP-strip-plan",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Open PR" }).waitFor();
      await p.locator(".kd-plan-where").waitFor();
    },
    data: {
      ...orderEmail,
      plans: { "1": emailPlan },
    },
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
]);
