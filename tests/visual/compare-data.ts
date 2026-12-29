import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import type { ModelOption } from "@moonvane/core/protocol";
import type { Page } from "playwright-core";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { cartFolder } from "../../src/renderer/example/cart.js";
import { pull } from "../../src/renderer/example/pull-review-data.js";
import type { PastSession } from "../../src/shared/ipc.js";

/** What the boards of two or more `compare-*` files are drawn with, and how they get there. */

export const now = Date.now();

export const HOUR = 3_600_000;

/** The folders the First board lists under "Folders from your Claude Code history". */
export const past: PastSession[] = [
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
  place: null,
}));

/** The C-queue board's sessions, in its sidebar's order. */
export const sessions: SessionInfo[] = [
  { title: "Session list layout", cwd: "/Users/me/Projects/kladler" },
  { title: "Fix sheet height", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Account header", cwd: "/Users/me/work/shop-web" },
  { title: "Dock icon states", cwd: "/Users/me/Projects/kladler" },
  // Its done ring: the board's "Done, unseen" row, the nearest a session marked done comes to it.
  { title: "Docs screenshots", cwd: "/Users/me/Projects/visual-companion", done: true as const },
  { title: "Catppuccin for tmux", cwd: "/Users/me/dotfiles" },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running", startedAt: now - HOUR }));

/** The empty-state boards' one quiet session, Account header. */
export const quiet: SessionInfo[] = sessions
  .filter((s) => s.title === "Account header")
  .map((s) => ({ ...s, id: "1" }));

export const pulls: InboxPull[] = [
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

/** What a session of the Workspace board says as the window connects to it: its last line. */
export const lastLine = (cwd: string, text: string) => [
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

/** Three sessions in two folders, and a history to pick a folder from: what a new session's board is drawn with. */
export const newSession: BridgeData = (() => {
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
      ...{ gitBranch: "main", screens: 0, decisions: 0, repository: cwd, place: null },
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

/** Opens home's menu of the mode. */
export const modeMenu = async (p: Page) => {
  await p.getByRole("button", { name: /^Mode:/ }).click();
  await p.locator('[role="menu"]:focus-within').getByRole("menuitem", { name: /^Plan/ }).waitFor();
};

/** Opens home's menu of the model. */
export const modelMenu = async (p: Page) => {
  await p.getByRole("button", { name: /^Model/ }).click();
  await p
    .locator('[role="menu"]:focus-within')
    .getByRole("menuitem", { name: /^Sonnet/ })
    .waitFor();
};

/** Opens home's menu of where the message goes. */
export const whereMenu = async (p: Page) => {
  await p.getByRole("button", { name: /^Where it runs/ }).click();
  // The menu shows a moment before it takes the focus, and a key pressed in between is lost.
  await p
    .locator('[role="menu"]:focus-within')
    .getByRole("menuitem", { name: /^Coordinate/ })
    .waitFor();
};

export const inboxOf = (pulls: InboxPull[], over: Partial<Extract<Inbox, { state: "synced" }>> = {}): Inbox => ({
  state: "synced",
  at: new Date(now - 60_000).toISOString(),
  pulls,
  failures: [],
  error: null,
  ...over,
});

/** The models as Claude Code 2.1.358 lists them, with the ones it keeps out of its short list. */
export const everyModel: ModelOption[] = [
  ["default", "Default (recommended)", "For complex work and everyday tasks"],
  ["opus", "Opus 5.6", "For complex work and everyday tasks"],
  ["fable", "Fable 5.2", "For your toughest challenges"],
  ["sonnet", "Sonnet 5.6", "Most efficient for simpler tasks"],
  ["haiku", "Haiku 5.5", "Fastest for quick answers"],
  ...["Opus 5.5", "Sonnet 5.5", "Fable 5.1", "Haiku 4.5", "Sonnet 5", "Opus 5", "Fable 5"].map((name) => [name, name]),
  ...["Opus 4.8", "Opus 4.7", "Opus 4.6"].map((name) => [name, name]),
].map(([value = "", displayName = "", description = ""]) => ({
  ...{ value, displayName, description },
  resolvedModel: value === "default" || value === "opus" ? "claude-opus-5-6" : null,
  efforts: ["low", "medium", "high", "xhigh", "max"],
  ...(value === displayName && { older: true as const }),
}));
