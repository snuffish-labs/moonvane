import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { SprintFound, TokenRights } from "@moonvane/azure-devops/protocol";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { draftOfFix } from "../../src/renderer/devops/start/item-draft.js";
import { messageWith } from "../../src/renderer/devops/start/message.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import {
  failedBuild,
  foundWork,
  MISSING,
  myWork,
  SIZES,
  SPLIT,
  sprint50,
  sprint51,
  sprint52,
  standUp,
  TEAMMATES,
  team,
  withColumns,
} from "../../src/renderer/example/devops-data.js";
import {
  FOLLOWS,
  HELLO,
  ITEMS,
  itemData,
  LONG_DESCRIPTION,
  readsOf,
  session,
  story,
  WAITS,
  work,
} from "../../src/renderer/example/item-data.js";
import { DRAFT, discussions, SUMMARY, THREADS } from "../../src/renderer/example/thread-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { details } from "../renderer/devops/work-item-details.js";
import { brokenLabels } from "./labels.js";
import { settingsStub, showSettings } from "./settings-bridge.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/**
 * The Work part of `npm run compare`: opens the built window as each board of the DevOps mockups shows it, at 1440×900
 * in Mocha and Latte, and writes it beside the board to dist/screenshots/compare. The boards are drawn from
 * docs/design/devops/mockups.html itself, so they have no render to keep. As in compare-boards.ts, only a page
 * error fails: how close they come is for the PR's author and reviewer to judge.
 */
const root = resolve(import.meta.dirname, "..", "..");
const mockups = `file://${resolve(root, "docs", "design", "devops", "mockups.html")}`;
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

const now = Date.now();
const synced = {
  state: "synced",
  at: new Date(now - 60_000).toISOString(),
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
} as const;
const base: BridgeData = {
  ...{ past: [], decisions: "[]", sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  work: { ...synced, items: [], failures: [] },
  discussions: { ...synced, items: [], failures: [] },
};
const found51 = sprint51(now);
const noSprint = { team, sprints: [], sprint: null };
const toSprint = (p: Page) => p.getByRole("tab", { name: "Sprint" }).click();

/** What the session of board follow-fix starts with. */
const cwd = "/Users/me/work/shop-api";
const builds = failedBuild(now);
const [build] = builds.state === "synced" ? builds.items : [];
if (!build?.step || "error" in build.step) throw new Error("The failed build has no step that failed");
const fix = await draftOfFix(build, build.step, { start: async () => ({ folder: cwd, discussions: true }) }, null);

/** Opens an item from My work's list; the panel beside it may name the same item as a task. */
const toItem = (title: string) => (p: Page) =>
  p.locator(".kd-list").getByRole("button", { name: title, exact: true }).press("Enter");
// #9012 is under With Claude, where opening the row opens its session; Open in the panel opens its page.
const retries = async (p: Page) => {
  await p.locator(".kd-list").getByRole("button", { name: story.title, exact: true }).click();
  await p
    .getByRole("complementary", { name: `#${story.id}` })
    .getByRole("button", { name: /^Open/ })
    .click();
};
const items: BridgeData = {
  ...itemData,
  builds,
  discussions: discussions(THREADS),
  drafts: { 9012: DRAFT },
  sprint: sprint51(now),
};
const ready = (p: Page) => p.getByRole("complementary", { name: "Details" }).waitFor();
/** The sheet that shows what a move to Resolved sends. */
const toMove = async (p: Page) => {
  await retries(p);
  await ready(p);
  await p.keyboard.press("m");
  await p.getByRole("menuitem", { name: /Resolved/ }).waitFor();
  await p.keyboard.press("3");
  await p.getByRole("textbox", { name: "Comment" }).fill("The retries are in !1493 and tested, @Anna L.");
  // Send is off until the sheet shows what the number links.
  await p.getByRole("dialog").getByText("!1493 Retry declined card payments").waitFor();
};
const toEdit = async (p: Page) => {
  await retries(p);
  await ready(p);
  await p.keyboard.press("i");
  await p.locator(".kd-prose").waitFor();
};
const long: BridgeData = {
  ...items,
  items: { ...items.items, 9012: { ...ITEMS.item, description: LONG_DESCRIPTION } },
};
const toLong = async (p: Page) => {
  await retries(p);
  await ready(p);
  await p.getByRole("button", { name: /^How to test/ }).waitFor();
};
const toStart = async (p: Page) => {
  await toItem(ITEMS["item-task"].title)(p);
  await ready(p);
  await p.keyboard.press("s");
  await p.getByRole("list", { name: "What Claude reads" }).waitFor();
};
/** Opens Threads, and there the discussion of one item. */
const toThread = (title: string | null) => async (p: Page) => {
  await p.getByRole("tab", { name: /^Threads/ }).click();
  if (title) await p.getByRole("button", { name: title }).click();
};
const threads: BridgeData = {
  ...base,
  sprint: sprint51(now),
  discussions: discussions(THREADS),
  items: Object.fromEntries(THREADS.map(({ id, title, comments }) => [id, details(id, { title, comments })])),
  drafts: { 9012: DRAFT },
  summaries: { 9040: SUMMARY },
};
const needsYou: BridgeData = {
  ...base,
  discussions: discussions(THREADS.filter((t) => t.waits === "you")),
  builds,
};
/** A session whose pull request asks to change its work items. */
const followed = (name: string): BridgeData => {
  const follow = FOLLOWS[name];
  if (!follow) throw new Error(`No ${name}`);
  return {
    ...base,
    sessions: [session("1", "Stop retries on cancel")],
    follows: [{ item: { organization: "shop", id: 9106 }, sessions: ["1"], at: now, follow }],
    said: { "1": [HELLO] },
  };
};
const toFollow = async (p: Page) => {
  await p.keyboard.press("Meta+1");
  await p.getByRole("button", { name: /^Send \d changes/ }).waitFor();
};

/** My work with a failed build, two old items and a session on one task. */
const mine: BridgeData = {
  ...base,
  work: myWork(now),
  builds: failedBuild(now, [9052]),
  discussions: discussions(THREADS),
  sprint: sprint51(now),
  items: { ...readsOf(myWork(now).items), 9012: ITEMS.item, 9052: ITEMS["item-bug"] },
  sessions: [
    {
      ...session("1", "Stop retries on cancel"),
      item: { organization: "shop", project: "Payments", id: 9106, title: "Stop retrying when the order is cancelled" },
    },
  ],
  standUp: standUp(now),
};
/** The picked item is read, beside the list. */
const beside = (p: Page) => p.getByRole("complementary").getByRole("heading", { name: "Description" }).waitFor();
const mineReady = async (p: Page) => {
  await p.getByRole("heading", { name: /^Needs you, \d+$/ }).waitFor();
  await beside(p);
};
/** Opens a row of My work in place. */
const toRow = (title: RegExp) => async (p: Page) => {
  await p.getByRole("button", { name: title }).focus();
  await p.keyboard.press("l");
};
const toBoard = async (p: Page) => {
  await toSprint(p);
  await p.getByRole("button", { name: /^Sprint: / }).waitFor();
  await p.keyboard.press("b");
  await p.locator(".kd-board .kd-list-title").first().focus();
};
/** Holds the card of the retry's settings, In review, over another column. */
const dragTo = async (p: Page, column: string) => {
  await p.getByRole("button", { name: "Settings for how long and how often to retry" }).hover();
  await p.mouse.down();
  const to = p.locator(".kd-board > *").filter({ hasText: new RegExp(`^${column}`) });
  await to.hover();
  await p.locator("[data-lit]").first().waitFor();
  // The first move over a column enters it, and the next is over it.
  for (const y of [200, 210]) await to.hover({ position: { x: 20, y } });
  await p.locator('[data-lit="over"]').waitFor();
};
/** With three items that have no tasks yet, as on its board. */
const withBare = (found: SprintFound): SprintFound => {
  const { sprint } = found;
  const [first] = sprint?.items ?? [];
  if (!sprint || !first) throw new Error("The sprint has no items");
  const titles = ["Refund an order in parts", "Show the fee before you pay", "Print a receipt from the order"];
  const bare = titles.map((title, i) => ({
    ...first,
    ...{ id: 9170 + i, title, state: "New", category: "proposed" as const, column: null, tasks: [] },
  }));
  return { ...found, sprint: { ...sprint, items: [...sprint.items, ...bare] } };
};
/** The first task, which the board picks, is one with a text and a parent. */
const inSprint = (sprint: SprintFound): BridgeData => ({
  ...{ ...base, sprint, sprintSizes: SIZES },
  items: { ...readsOf(sprint.sprint?.items), 90402: { ...ITEMS["item-task"], id: 90402 } },
});
const atSprint = async (p: Page) => {
  await toSprint(p);
  await p.getByRole("button", { name: /^Sprint: / }).waitFor();
};
const all: BridgeData = {
  ...{ ...base, sprint: sprint51(now), found: foundWork(now) },
  items: readsOf(foundWork(now).items),
};
const toAll = async (p: Page, words = "", found?: RegExp) => {
  await p.getByRole("tab", { name: "All items" }).click();
  if (!found) return beside(p);
  await p.getByRole("textbox", { name: "Find by words or number" }).fill(words);
  await p.getByRole("heading", { name: found }).waitFor();
};

/** Each board, what the window is given to show it, and the way there from Work. `as` tells two builds of one board apart. */
const BOARDS: { board: string; as?: string; data: BridgeData; open: (page: Page) => Promise<void> }[] = [
  {
    board: "my-empty",
    data: base,
    open: (p) => p.getByText(/^Nothing in Azure DevOps is yours/).waitFor(),
  },
  {
    board: "sprint-picker",
    data: { ...base, sprint: sprint51(now), sprintSizes: SIZES },
    open: async (p) => {
      await toSprint(p);
      await p.getByRole("button", { name: "Sprint: Sprint 51" }).click();
      await p.getByRole("menuitem", { name: /^Sprint 52.*5 items/ }).waitFor();
    },
  },
  {
    board: "loading",
    data: { ...base, sprint: noSprint, sprintFails: null },
    open: async (p) => {
      await toSprint(p);
      await p.getByText(/^Reading the sprint from/).waitFor();
    },
  },
  {
    board: "loading",
    as: "loading-my-work",
    data: { ...base, work: { state: "syncing" } },
    open: (p) => p.getByText(/^Reading your work items from/).waitFor(),
  },
  {
    board: "no-access",
    data: {
      ...base,
      sprint: noSprint,
      sprintNoAccess: "You don't have access to the team Payments in shop, or it no longer exists",
    },
    open: async (p) => {
      await toSprint(p);
      await p.getByRole("button", { name: "Pick another team" }).waitFor();
    },
  },
  {
    board: "error-first",
    data: { ...base, sprint: noSprint, sprintFails: "Azure DevOps answered 503 Service Unavailable for /shop" },
    open: async (p) => {
      await toSprint(p);
      await p.getByText(/^Couldn't read the sprint/).waitFor();
    },
  },
  {
    board: "error-first",
    as: "error-first-my-work",
    data: {
      ...base,
      work: {
        ...{ state: "failed", signInRefused: false, offline: false, next: null },
        error: "Azure DevOps answered 503 Service Unavailable for /shop",
      },
    },
    open: (p) => p.getByText(/^Couldn't read your work items/).waitFor(),
  },
  {
    board: "follow-fix",
    data: {
      ...base,
      builds,
      starts: { id: "fix", cwd, state: "running", startedAt: now },
      said: {
        fix: [
          {
            ...{ type: "hello", auth: "subscription", threadId: "fix" },
            context: { cwd, forkOf: null, sessionId: null },
            messages: [
              {
                ...{ id: "u1", role: "user", metadata: { mvTurn: { startedAt: now - 8_000 } } },
                parts: [{ type: "text", content: messageWith(fix.words, fix.parts, fix.host) }],
              },
            ],
          },
        ],
      },
    },
    open: async (p) => {
      await p.locator(".kd-list-group button[aria-expanded]").click();
      await p.getByRole("button", { name: /^Fix in a session/ }).click();
      await p.getByText(/^The build on feature/).waitFor();
    },
  },
  { board: "item", data: items, open: retries },
  { board: "item-bug", data: { ...items, builds: failedBuild(now, [9052]) }, open: toItem(ITEMS["item-bug"].title) },
  { board: "item-task", data: items, open: toItem(ITEMS["item-task"].title) },
  { board: "item-thin", data: items, open: toItem(ITEMS["item-thin"].title) },
  { board: "item-unchecked", data: { ...items, checks: {} }, open: retries },
  {
    board: "item-history",
    data: items,
    open: async (p) => {
      await retries(p);
      await ready(p);
      await p.keyboard.press("h");
      await p.getByRole("button", { name: "Show 13 older changes" }).waitFor();
    },
  },
  {
    board: "item-mention",
    data: items,
    open: async (p) => {
      await retries(p);
      await ready(p);
      await p.keyboard.press("r");
      await p.keyboard.type("@jo");
      await p.getByRole("option", { name: "Johanna Ek" }).waitFor();
    },
  },
  {
    board: "item-link",
    data: items,
    open: async (p) => {
      await retries(p);
      await ready(p);
      await p.keyboard.press("r");
      await p.keyboard.type("#card");
      await p.getByRole("option", { name: /9052/ }).waitFor();
    },
  },
  {
    board: "item-move",
    data: items,
    open: async (p) => {
      await retries(p);
      await ready(p);
      await p.keyboard.press("m");
      await p.getByRole("menuitem", { name: /Resolved/ }).waitFor();
    },
  },
  {
    board: "item-send",
    data: items,
    open: toMove,
  },
  {
    board: "item-refused",
    data: items,
    open: async (p) => {
      await toMove(p);
      await p.keyboard.press("Meta+Enter");
      await p.getByRole("combobox", { name: "Resolved Reason" }).waitFor();
    },
  },
  { board: "item-folded", data: long, open: toLong },
  {
    board: "item-unfolded",
    data: long,
    open: async (p) => {
      await toLong(p);
      await p.keyboard.press("ArrowRight");
    },
  },
  { board: "item-edit", data: items, open: toEdit },
  {
    board: "item-conflict",
    data: items,
    open: async (p) => {
      await toEdit(p);
      await p.keyboard.press("Meta+/");
      const field = p.getByRole("textbox", { name: "The description of #9012" });
      await field.fill((await field.inputValue()).replace("for a while", "for up to three days"));
      await p.keyboard.press("Meta+Enter");
      await p.getByRole("dialog", { name: "Edit Payments #9012's description" }).waitFor();
      await p.keyboard.press("Meta+Enter");
      await p.getByRole("button", { name: /^Keep theirs/ }).waitFor();
    },
  },
  {
    board: "read-only",
    data: { ...items, items: { ...items.items, 9012: { ...ITEMS.item, readOnly: "any" } } },
    open: retries,
  },
  {
    board: "expired",
    data: {
      ...items,
      work: { ...work, error: "Azure DevOps refused the sign-in.", signInRefused: true },
      itemsFail: "Azure DevOps refused the sign-in",
    },
    open: retries,
  },
  {
    board: "offline-outbox",
    data: {
      ...items,
      work: { ...work, error: "MoonVane can't reach Azure DevOps", offline: true },
      unsent: [WAITS],
    },
    open: async (p) => {
      await retries(p);
      await p.keyboard.press("w");
      await p.getByRole("dialog", { name: "Waits to go out" }).waitFor();
    },
  },
  { board: "threads", data: threads, open: toThread(null) },
  {
    board: "threads-long",
    data: threads,
    open: async (p) => {
      await toThread("Move the monthly payout report")(p);
      await p.getByText("in short. Only you see it.").waitFor();
    },
  },
  {
    board: "threads-edit",
    data: threads,
    open: async (p) => {
      await toThread(null)(p);
      await p.getByRole("button", { name: "Draft with Claude" }).waitFor();
      await p.keyboard.press("d");
      await p.getByText("Claude's draft").waitFor();
      await p.keyboard.press("e");
      await p.getByRole("button", { name: "Post to #9012" }).waitFor();
    },
  },
  { board: "threads-empty", data: { ...base, discussions: discussions([]) }, open: toThread(null) },
  {
    board: "needs-you",
    data: needsYou,
    open: async (p) => {
      await p.keyboard.press("Meta+0");
      await p.getByRole("heading", { name: /^Retry declined card payments/ }).waitFor();
    },
  },
  {
    board: "needs-you-build",
    data: needsYou,
    open: async (p) => {
      await p.keyboard.press("Meta+0");
      await p.getByRole("heading", { name: /^Retry declined card payments/ }).waitFor();
      for (let i = 0; i < 3; i++) await p.keyboard.press("j");
      await p.getByRole("heading", { name: /^The build failed/ }).waitFor();
    },
  },
  { board: "follow-opened", data: followed("follow-opened"), open: toFollow },
  { board: "follow-merged", data: followed("follow-merged"), open: toFollow },
  { board: "start", data: { ...items, starts: { ...session("9", ""), cwd } }, open: toStart },
  { board: "start-no-folder", data: items, open: toStart },
  { board: "my-work", data: mine, open: mineReady },
  { board: "my-build-failed", data: mine, open: toRow(/^Refund webhook writes/) },
  { board: "my-untouched", data: mine, open: toRow(/^Replace the old currency list/) },
  {
    board: "stand-up",
    data: mine,
    open: async (p) => {
      await mineReady(p);
      await p.keyboard.press("u");
      await p
        .getByRole("dialog", { name: "Stand-up" })
        .getByText(/^Finished the worker/)
        .waitFor();
    },
  },
  {
    board: "error",
    data: { ...mine, work: { ...myWork(now), error: "Azure DevOps answered 503 Service Unavailable for /shop" } },
    open: (p) => p.getByText(/503/).waitFor(),
  },
  {
    board: "palette",
    data: mine,
    open: async (p) => {
      await mineReady(p);
      await p.keyboard.press("Meta+k");
      await p.locator(".kd-palette-find").fill("#90");
      await p.getByRole("option", { name: /#?9012/ }).waitFor();
    },
  },
  {
    board: "sprint",
    data: inSprint(sprint51(now)),
    open: async (p) => {
      await atSprint(p);
      await beside(p);
    },
  },
  {
    board: "sprint-mine",
    data: inSprint(sprint51(now)),
    open: async (p) => {
      await atSprint(p);
      await p.getByText("Mine", { exact: true }).click();
    },
  },
  { board: "sprint-board", data: inSprint(sprint51(now)), open: toBoard },
  {
    board: "sprint-board-folded",
    data: inSprint(sprint51(now)),
    open: async (p) => {
      await toBoard(p);
      await p.getByRole("button", { name: /^Doing \d/, expanded: true }).click();
      await p.locator(".kd-board .kd-list-title").first().focus();
    },
  },
  {
    board: "sprint-board-bare",
    data: inSprint(withBare(sprint51(now))),
    open: async (p) => {
      await toBoard(p);
      await p.getByRole("button", { name: /^3 items without tasks/ }).click();
      await p.mouse.move(0, 0);
    },
  },
  {
    board: "sprint-board-move",
    data: {
      ...inSprint(sprint51(now)),
      states: itemData.states ?? [],
      sprints: itemData.sprints ?? [],
    },
    open: async (p) => {
      await toBoard(p);
      await p.locator(".kd-board .kd-list-title").first().click();
      await p.getByRole("complementary", { name: "#90402" }).getByRole("list").waitFor();
      await p.keyboard.press("m");
      await p.getByRole("menuitem").first().waitFor();
    },
  },
  {
    board: "sprint-board-drag",
    data: inSprint(sprint51(now)),
    open: async (p) => {
      await toBoard(p);
      await dragTo(p, "Doing");
    },
  },
  {
    board: "sprint-board-dropped",
    data: { ...inSprint(sprint51(now)), dropped: { state: "sent" } },
    open: async (p) => {
      await toBoard(p);
      await dragTo(p, "Doing");
      await p.mouse.up();
      await p.getByRole("button", { name: /^Undo/ }).waitFor();
      await p.mouse.move(0, 0);
    },
  },
  {
    board: "sprint-board-refused",
    data: {
      ...inSprint(sprint51(now)),
      dropped: {
        ...{ state: "refused", error: "TF401320: Tested by can't be empty.", mayNot: null },
        asks: [{ field: "Shop.TestedBy", name: "Tested by", values: [] }],
      },
    },
    open: async (p) => {
      await toBoard(p);
      await dragTo(p, "Done");
      await p.mouse.up();
      await p.getByRole("button", { name: /^Fill it in/ }).waitFor();
      await p.mouse.move(0, 0);
    },
  },
  {
    board: "sprint-board-scrum",
    data: inSprint(withColumns(sprint51(now), { t: "To Do", d: "In Progress", r: "In Progress", x: "Done" })),
    open: toBoard,
  },
  {
    board: "sprint-board-custom",
    data: inSprint(
      withColumns(sprint51(now), { t: "Ready", d: "Building", r: "Code review", x: "Released" }, ["Test"]),
    ),
    open: toBoard,
  },
  { board: "sprint-previous", data: inSprint(sprint50(now)), open: atSprint },
  { board: "sprint-next", data: inSprint(sprint52(now)), open: atSprint },
  {
    board: "sprint-view-menu",
    data: inSprint(sprint51(now)),
    open: async (p) => {
      await atSprint(p);
      await p.keyboard.press("v");
      await p.getByRole("menu", { name: "View" }).waitFor();
    },
  },
  {
    board: "sprint-empty",
    data: { ...base, sprint: { ...found51, sprint: found51.sprint && { ...found51.sprint, items: [] } } },
    open: atSprint,
  },
  { board: "sprint-none", data: { ...base, sprint: noSprint }, open: toSprint },
  {
    board: "item-split",
    data: {
      ...inSprint(sprint52(now)),
      items: { 9063: { ...ITEMS.item, id: 9063 } },
      split: SPLIT,
      teammates: TEAMMATES,
    },
    open: async (p) => {
      await atSprint(p);
      await p.getByRole("button", { name: /^Pay with a gift card/ }).focus();
      await p.keyboard.press("t");
      await p.getByRole("dialog").getByRole("textbox").nth(5).waitFor();
    },
  },
  {
    board: "offline",
    data: {
      ...base,
      sprintOffline: { at: new Date(now - 60 * 60_000).toISOString(), read: sprint51(now) },
    },
    open: atSprint,
  },
  { board: "all-items", data: all, open: (p) => toAll(p) },
  { board: "all-items-found", data: all, open: (p) => toAll(p, "refund", /with “refund”/) },
  { board: "all-items-no-match", data: all, open: (p) => toAll(p, "voucher", /with “voucher”/) },
];

/** The boards of Settings › Accounts: what differs from the stub's sign-in, the team followed, and a text to wait for. */
const HAS: TokenRights = { ...MISSING, workItems: "has" };
const contoso = { ...team, organization: "contoso" };
const CONNECT = [
  { board: "connect", account: { rights: HAS }, follows: contoso, ready: "✓ Has it" },
  { board: "connect-first", account: { state: "signed-out" }, follows: null, ready: "Personal access token" },
  { board: "connect-team", account: { rights: HAS }, follows: null, ready: "✓ Has it" },
  {
    board: "connect-expired",
    account: { state: "error", via: "token", error: "Azure DevOps says the token ran out" },
    follows: contoso,
    ready: "Azure DevOps says the token ran out",
  },
  // The rights of a token for one organization, one of them missing.
  { board: "connect-missing", account: { rights: MISSING }, follows: contoso, ready: "✗ Missing" },
];

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4177, strictPort: false },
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

type Mode = "mocha" | "latte";

/** A board of the mockups, as `window.mock` shows it. */
async function boardOf(board: string, theme: Mode): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, reducedMotion: "reduce" });
  await page.goto(mockups);
  await page.evaluate(`mock.set({ w: 1440, theme: "${theme}", fit: 0 }); mock.show("${board}")`);
  await page.evaluate("document.fonts.ready");
  const shot = await page.locator("#app").screenshot();
  await page.close();
  return shot;
}

describe.each(["mocha", "latte"] as const)("the Work boards beside the build in %s", (mode) => {
  const newPage = async (errors: string[]) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: mode === "mocha" ? "dark" : "light",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (e) => errors.push(e.message));
    return page;
  };
  const write = async (page: Page, board: string, as: string) => {
    expect(await brokenLabels(page)).toEqual([]);
    // The guide pictures the build alone (scripts/docs-screenshots.ts).
    const build = await page.screenshot({ path: resolve(out, "build", `${as}-${mode}.png`) });
    await sideBySide(page, `${as} · ${mode}`, await boardOf(board, mode), build, resolve(out, `${as}-${mode}.png`));
    await page.close();
  };

  // Side by side, as in compare-boards.ts: each board has its own page.
  it.concurrent.each(BOARDS.map((b) => ({ as: b.board, ...b })))(
    "writes $as beside its board",
    async ({ board, as, data, open }) => {
      const errors: string[] = [];
      const page = await newPage(errors);
      await page.addInitScript(installBridge, withEntries(data));
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+Shift+d");
      await open(page);
      await write(page, board, as);
      expect(errors).toEqual([]);
    },
    60_000,
  );

  it.concurrent.each(CONNECT)(
    "writes $board beside its board",
    async ({ board, account, follows, ready }) => {
      const errors: string[] = [];
      const page = await newPage(errors);
      const connected = `(() => {
        const { settings } = window.moonvane;
        const account = settings.devOps.account;
        settings.devOps.account = async () => ({ ...(await account()), ...${JSON.stringify(account)} });
        const onChange = settings.onChange;
        settings.onChange = (fn) => onChange((now) => fn({ ...now, team: ${JSON.stringify(follows)} }));
      })()`;
      await showSettings(page, url, "Accounts", [settingsStub, connected]);
      await page.getByText(ready).first().waitFor();
      await write(page, board, board);
      expect(errors).toEqual([]);
    },
    60_000,
  );
});
