import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type {
  CriteriaCheck,
  Follow,
  ItemChange,
  ItemHistory,
  NearItem,
  Unsent,
  Work,
  WorkItemDetails,
  WorkItemPerson,
} from "@moonvane/azure-devops/protocol";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";

/**
 * Opens the example items of the DevOps mockups (boards item, item-bug, item-task and item-thin, that one read only)
 * from My work in the built window, and a comment on one (board item-send), screenshots each to dist/screenshots and
 * runs axe over it.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4185, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const now = Date.now();
const ago = (days: number) => new Date(now - days * 24 * 3_600_000).toISOString();
const html = (text: string) => ({ format: "html" as const, text });
const list = (tag: "ul" | "ol", items: string[]) =>
  html(`<${tag}>${items.map((i) => `<li>${i}</li>`).join("")}</${tag}>`);

const you: WorkItemPerson = { name: "Sam N.", you: true };
const anna: WorkItemPerson = { name: "Anna L.", id: "00000000-0000-4000-8000-000000000008" };
const jonas: WorkItemPerson = { name: "Jonas B." };
const elif: WorkItemPerson = { name: "Elif D." };

const near = (
  id: number,
  type: string,
  title: string,
  state: string,
  category: NearItem["category"],
  assigned: WorkItemPerson | null = you,
): NearItem => ({ organization: "shop", id, type, title, state, category, assigned });

const page = (item: NearItem, over: Partial<WorkItemDetails>): WorkItemDetails => ({
  ...item,
  project: "Payments",
  rev: 23,
  sprint: "Payments\\Sprint 51",
  createdBy: anna,
  description: null,
  criteria: null,
  steps: null,
  severity: null,
  foundIn: null,
  remaining: null,
  related: { parent: null, children: [], beside: [] },
  comments: [],
  branches: [],
  pulls: [],
  morePulls: 0,
  attachments: [],
  failed: null,
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${item.id}`,
  ...over,
});

const pull = (id: number, title: string, approvals: number) => ({
  id,
  title,
  repositoryId: "r1",
  repository: "web",
  project: "Payments",
  status: "active",
  head: "c1",
  approvals,
  reviewers: 2,
  url: `https://dev.azure.com/shop/Payments/_git/shop-api/pullrequest/${id}`,
});
const said = (id: number, author: WorkItemPerson, text: string, days: number) => ({
  id,
  author,
  text: html(`<div>${text}</div>`),
  created: ago(days),
  edited: false,
});

const story = near(
  9012,
  "User Story",
  "Retry declined card payments before the order is cancelled",
  "Active",
  "inProgress",
);
const email = near(9108, "Task", "Email the customer when the last retry fails", "To do", "proposed");
const tasks = [
  near(9106, "Task", "Stop retrying when the order is cancelled", "Doing", "inProgress"),
  near(9111, "Task", "Settings for how long and how often to retry", "In review", "resolved", jonas),
  email,
  near(9102, "Task", "Decide when a declined card is worth trying again", "Done", "finished"),
  near(9103, "Task", "Add the retry queue and its table", "Done", "finished"),
  near(9105, "Task", "Worker that charges the card again when it is due", "Done", "finished"),
  near(9109, "Task", "Show “payment pending” in checkout", "Done", "finished", elif),
];
const lastEmail = "The customer gets one email when the last try fails";

const ITEMS = {
  item: page(story, {
    description: html(
      "<div>When a card is declined for a temporary reason, such as too little money on it, we cancel the order at once. About one order in thirty is lost this way. Try the card again for a while before we give up, and tell the customer what is happening.</div>",
    ),
    criteria: list("ul", [
      "A card declined for a temporary reason is tried again, at most three times",
      "The customer is never charged twice",
      "Checkout says the payment is pending",
      "Nothing is charged after the order is cancelled",
      lastEmail,
    ]),
    remaining: 8,
    related: {
      parent: { ...near(8801, "Feature", "Fewer lost orders", "Active", "inProgress"), criteria: null },
      children: tasks,
      beside: [],
    },
    comments: [
      said(1, jonas, "Can the number of tries be a setting? Support will ask for it.", 5),
      said(2, you, "Yes, it is one now.", 5),
      said(3, { name: "Mikael R." }, "Texts for the email are in the sheet, all three languages.", 3),
      said(4, anna, "Should the email go out in the customer’s language or in the shop’s?", 0.1),
    ],
    branches: ["feature/9012-retry-cards"],
    pulls: [pull(1493, "Retry declined card payments", 1)],
    attachments: [
      { name: "decline-codes.xlsx", size: 48_000, url: "https://dev.azure.com/shop/_apis/wit/attachments/1" },
      { name: "pending-page-sketch.png", size: 310_000, url: "https://dev.azure.com/shop/_apis/wit/attachments/2" },
    ],
  }),
  "item-bug": page(
    near(9052, "Bug", "Refund webhook writes the first six digits of the card to the log", "Active", "inProgress"),
    {
      steps: list("ol", [
        "Refund an order that was paid by card.",
        "Let the card provider answer with an error.",
        "Look for the refund in the webhook’s log.",
      ]),
      severity: "2 - High",
      foundIn: "shop-api 4.18",
      related: {
        parent: { ...near(8790, "Feature", "Card data stays safe", "Active", "inProgress"), criteria: null },
        children: [],
        beside: [],
      },
      pulls: [pull(1468, "Refunds: mask card data before anything is logged", 0)],
    },
  ),
  "item-task": page(email, {
    createdBy: you,
    description: html(
      "One email when the third try is declined: the order could not be paid, with a link to pay again. Not when the order was cancelled meanwhile.",
    ),
    remaining: 5,
    related: {
      parent: { ...story, criteria: list("ul", [lastEmail]) },
      children: [],
      beside: tasks.filter((t) => t !== email),
    },
  }),
  "item-thin": page(
    near(9061, "User Story", "Search is slow for merchants with more than 100,000 orders", "New", "proposed", null),
    {
      sprint: "Payments",
      readOnly: "any",
      comments: [
        said(1, elif, "Two merchants wrote about this last week. It takes 20 seconds for the largest one.", 1),
      ],
    },
  ),
};

const found = (criterion: string, state: CriteriaCheck["criteria"][0]["state"], path: string | null, note: string) => ({
  ...{ criterion, state, path, note },
});
/** What Claude found of the criteria on board item. */
const CHECK: CriteriaCheck = {
  at: new Date(now - 25 * 60_000).toISOString(),
  pull: 1493,
  repositoryId: "r1",
  head: "c1",
  criteria: [
    found(
      "A card declined for a temporary reason is tried again, at most three times",
      "met",
      "src/payments/retryPolicy.test.ts",
      "Tries three times and then stops",
    ),
    found(
      "The customer is never charged twice",
      "met",
      "src/payments/chargeWorker.test.ts",
      "Also when the bank answers late",
    ),
    found(
      "Checkout says the payment is pending",
      "met",
      "src/checkout/PaymentPending.tsx",
      "Shown while a retry is due",
    ),
    found(
      "Nothing is charged after the order is cancelled",
      "underWay",
      "src/payments/queue.ts",
      "A retry on its way still runs",
    ),
    found(lastEmail, "notStarted", null, "Nothing here sends an email"),
  ],
};

const mikael: WorkItemPerson = { name: "Mikael R." };
const save = (id: number, by: WorkItemPerson, days: number, did: Partial<ItemChange>): ItemChange => ({
  ...{ id, by, at: ago(days), fields: [], links: [] },
  ...did,
});
const sprintIs = (from: string, to: string) => ({ field: "iteration path", before: from, after: to });
/** What was changed on board item-history. */
const HISTORY: ItemHistory = {
  before: null,
  changes: [
    save(23, you, 0, { fields: [{ field: "state", before: "New", after: "Active" }] }),
    save(22, mikael, 3, { links: [{ kind: "file", name: "decline-codes.xlsx" }] }),
    save(21, you, 3.2, { links: [{ kind: "pull", name: "1493" }] }),
    save(20, jonas, 4, { commented: true }),
    save(19, anna, 4.2, {
      fields: [
        {
          field: "acceptance criteria",
          before: "- The customer is charged once per order\n- One email",
          after: "- The customer is never charged twice\n- One email",
        },
      ],
    }),
    save(18, you, 5, { fields: [{ field: "remaining work", before: "12", after: "8" }] }),
    save(17, you, 5.1, { links: tasks.map((t) => ({ kind: "task" as const, name: String(t.id) })) }),
    save(16, anna, 8, { fields: [sprintIs("Payments\\Sprint 52", "Payments\\Sprint 51")] }),
    save(15, anna, 9, { fields: [{ field: "title", before: "Retry payments", after: story.title }] }),
    ...Array.from({ length: 14 }, (_, i) =>
      save(14 - i, anna, 10 + i, i === 13 ? { created: true } : { commented: true }),
    ),
  ],
};

const work: Work = {
  state: "synced",
  at: ago(0),
  items: Object.values(ITEMS).map(({ organization, project, id, type, title, state, category, sprint, url }) => ({
    ...{ organization, project, id, type, title, state, sprint, url },
    category: category === "proposed" ? category : "inProgress",
    changed: ago(1),
  })),
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
};

const session = (id: string, title: string, done?: true) => ({
  ...{ id, title, cwd: "/Users/me/work/shop-api", mode: null, model: null, state: "running" as const, startedAt: now },
  item: { organization: "shop", project: "Payments", id: 9012, title: story.title },
  ...(done && { done }),
});

const UNSENT = { organization: "shop", id: 9012, title: story.title, rev: 23 };
const WAITS: Unsent = {
  ...{ ...UNSENT, key: "a", held: null },
  approved: {
    comment: {
      ...{ draft: "a", mentions: [] },
      text: "In the customer’s. The order keeps the language they checked out in, so the email uses that and falls back to the shop’s.",
    },
  },
};
const MOVED: Unsent = {
  ...{ ...UNSENT, key: "b", held: { why: "changed", rev: 25, now: "Resolved" } },
  approved: { change: { what: "state", rev: 23, from: "Active", to: "Closed", comment: null, filled: [] } },
};

const SIZES = [
  { width: 900, height: 812 },
  { width: 1440, height: 900 },
  { width: 3440, height: 1440 },
];

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "shows each kind of item in %s, from 900 px to ultrawide, without a serious axe issue",
  async (mode, colorScheme) => {
    const data: BridgeData = {
      past: [],
      decisions: "[]",
      sessions: [session("1", "Retry worker", true), session("2", "Stop retries on cancel")],
      waiting: [],
      inbox: { state: "signed-out" },
      states: [
        { name: "New", category: "proposed" },
        { name: "Active", category: "inProgress" },
        { name: "Resolved", category: "resolved" },
        { name: "Closed", category: "finished" },
      ],
      sprints: [
        { kind: "sprint", name: "Sprint 52", path: "Payments\\Sprint 52" },
        { kind: "backlog", name: "Backlog", path: "Payments" },
      ],
      edited: {
        format: "html",
        text: "<div>When a card is declined for a temporary reason, such as too little money on it, we cancel the order at once. About one order in thirty is lost this way. Try the card again at most three times before we give up, and tell the customer what is happening.</div>",
      },
      itemMoved: {
        ...{ state: "refused", mayNot: null },
        error: "TF401320: Rule Error for field Resolved Reason. Error code: Required, HasValues, InvalidEmpty.",
        asks: [{ field: "Shop.ResolvedReason", name: "Resolved Reason", values: ["Fixed", "As designed"] }],
      },
      work,
      items: Object.fromEntries(Object.values(ITEMS).map((item) => [item.id, item])),
      checks: { 9012: CHECK },
      histories: { 9012: HISTORY },
      diffs: [],
    };
    const wrong: string[] = [];
    const devOps = async (shown: BridgeData) => {
      const window = await browser.newPage({
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      window.on("pageerror", (e) => wrong.push(e.message));
      await window.addInitScript(installBridge, shown);
      await window.goto(url);
      await windowReady(window);
      await window.keyboard.press("Meta+Shift+d");
      await window.addScriptTag({ content: axe.source });
      return window;
    };
    const check = async (window: Page, name: string, of = "html") => {
      const results = (await window.evaluate(`axe.run("${of}")`)) as axe.AxeResults;
      for (const v of results.violations)
        if (v.impact === "serious" || v.impact === "critical")
          wrong.push(`${name}: ${v.id} ${v.nodes.map((n) => n.target).join(", ")}`);
    };
    const shoot = async (window: Page, name: string) => {
      for (const size of SIZES) {
        await window.setViewportSize(size);
        await window.screenshot({ path: resolve(shots, `${name}-${size.width}-${mode}.png`) });
        const spills = await window.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (spills) wrong.push(`${name} is wider than ${size.width}`);
        await check(window, `${name} ${size.width}`);
      }
      await window.setViewportSize({ width: 1440, height: 900 });
    };
    const window = await devOps(data);
    await window.setViewportSize({ width: 3440, height: 1440 });
    await window.getByText("The customer is never charged twice").waitFor();
    // Text beside the list can be marked while the keys stay with the list.
    await window.getByText("When a card is declined for a temporary reason").click({ clickCount: 3 });
    expect(await window.evaluate(() => getSelection()?.toString())).toContain("When a card is declined");
    expect(await window.evaluate(() => document.activeElement?.textContent)).toBe(`${ITEMS.item.title} #9012`);
    await window.evaluate(() => getSelection()?.empty());
    await window.screenshot({ path: resolve(shots, `my-work-3440-${mode}.png`) });
    await check(window, "my work");
    await window.setViewportSize({ width: 1440, height: 900 });
    for (const [name, item] of Object.entries(ITEMS)) {
      await window.getByRole("button", { name: item.title }).click();
      await window.getByRole("complementary", { name: "Details" }).waitFor({ state: "attached" });
      await shoot(window, name);
      if (name === "item") {
        await window.keyboard.press("r");
        await window.keyboard.type("@Anna L. in the customer’s. The order keeps the language they checked out in.");
        await window.screenshot({ path: resolve(shots, `item-reply-1440-${mode}.png`) });
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("dialog", { name: "Comment on #9012" }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-send-1440-${mode}.png`) });
        await check(window, "the sheet");
        await window.keyboard.press("Escape");
        await window.keyboard.press("Escape");
        await window.keyboard.press("m");
        await window.getByRole("menuitem", { name: /Resolved/ }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-move-1440-${mode}.png`) });
        await check(window, "the states");
        await window.keyboard.press("3");
        await window.getByRole("textbox", { name: "Comment" }).fill("The retries are in !1493 and tested, @Anna L.");
        await window.screenshot({ path: resolve(shots, `item-moving-1440-${mode}.png`) });
        // Not the page under it, whose keys the sheet has: axe asks for some there.
        await check(window, "the move", ".kd-sheet");
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("combobox", { name: "Resolved Reason" }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-refused-1440-${mode}.png`) });
        await check(window, "the refused move", ".kd-sheet");
        await window.keyboard.press("Escape");
        await vi.waitFor(async () =>
          expect(await window.evaluate(() => document.activeElement?.textContent)).toBe("ActiveM"),
        );
        await window.keyboard.press("i");
        await window.screenshot({ path: resolve(shots, `item-edit-1440-${mode}.png`) });
        await check(window, "the edit");
        const field = window.getByRole("textbox", { name: "The description of #9012" });
        await field.fill((await field.inputValue()).replace("for a while", "for up to three days"));
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("dialog", { name: "Edit #9012's description" }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-saving-1440-${mode}.png`) });
        await check(window, "the edit's sheet", ".kd-sheet");
        await window.keyboard.press("Meta+Enter");
        await window.getByRole("button", { name: /^Keep theirs/ }).waitFor();
        await window.screenshot({ path: resolve(shots, `item-conflict-1440-${mode}.png`) });
        await check(window, "the conflict");
        await window.keyboard.press("Enter");
      }
      await window.keyboard.press("Escape");
    }
    await window.close();
    const unchecked = await devOps({ ...data, checks: {} });
    await unchecked.getByRole("button", { name: story.title }).click();
    await unchecked.getByRole("button", { name: /^Check the criteria/ }).waitFor();
    await shoot(unchecked, "item-unchecked");
    await unchecked.keyboard.press("h");
    await unchecked.getByRole("button", { name: "Show 13 older changes" }).waitFor();
    await shoot(unchecked, "item-history");
    await unchecked.close();
    const offline = await devOps({
      ...data,
      work: { ...work, error: "MoonVane can't reach Azure DevOps", offline: true },
      unsent: [WAITS],
    });
    await offline.getByRole("button", { name: story.title }).click();
    await shoot(offline, "item-offline");
    await offline.keyboard.press("w");
    await offline.getByRole("dialog", { name: "Waits to go out" }).waitFor();
    await offline.screenshot({ path: resolve(shots, `outbox-1440-${mode}.png`) });
    await check(offline, "what waits", ".kd-sheet");
    await offline.close();
    const held = await devOps({ ...data, unsent: [MOVED, WAITS] });
    await held.getByText("A change wasn't sent.").waitFor();
    await held.keyboard.press("w");
    await held.getByRole("button", { name: /^Send it anyway/ }).waitFor();
    await held.screenshot({ path: resolve(shots, `outbox-held-1440-${mode}.png`) });
    await check(held, "what was held", ".kd-sheet");
    await held.close();
    expect(wrong).toEqual([]);
  },
  60_000,
);

const HELLO = {
  ...{ type: "hello", auth: "subscription", threadId: "t1", cards: [], openScreens: [], busy: false, handover: null },
  ...{ stopped: false, context: { cwd: "/Users/me/work/shop-api", forkOf: null, sessionId: null } },
  settings: { model: null, effort: "high", mode: "default", models: [] },
  messages: [
    {
      ...{ id: "u1", role: "user" },
      parts: [{ type: "text", content: "Do #9106. Also when the worker already holds the retry." }],
    },
    {
      ...{ id: "a1", role: "assistant" },
      parts: [{ type: "text", content: "## A cancelled order leaves the retry queue at once." }],
    },
  ],
};
const pullOf = {
  organization: "shop",
  projectId: "p1",
  repositoryId: "r1",
  id: 1493,
  url: "https://dev.azure.com/shop",
};
const change = (item: { id: number; title: string }, from: string, to: string, of: string | null, left?: number) => ({
  kind: "move" as const,
  item: { organization: "shop", id: item.id, title: item.title, url: "https://dev.azure.com/shop", of },
  move: { what: "state" as const, rev: 4, from, to, comment: null, filled: [] },
  hours: left === undefined ? null : { left, field: "Microsoft.VSTS.Scheduling.RemainingWork" },
});
const stops = near(9106, "Task", "Stop retrying when the order is cancelled", "Doing", "inProgress");
const settings = near(9111, "Task", "Settings for how long and how often to retry", "In review", "resolved");
const FOLLOWS: Record<string, Follow> = {
  "follow-opened": {
    ...{ when: "opened", pull: pullOf, stays: null },
    changes: [
      { kind: "link", item: { organization: "shop", id: 9012, title: story.title, url: pullOf.url, of: null } },
      change(stops, "Doing", "In review", null),
    ],
  },
  "follow-merged": {
    ...{ when: "merged", pull: pullOf, stays: { id: 9012, state: "Active" } },
    changes: [change(stops, "In review", "Done", null, 2), change(settings, "In review", "Done", "Jonas B.")],
  },
};

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "offers to follow a session's pull request in %s, without a serious axe issue",
  async (mode, colorScheme) => {
    const wrong: string[] = [];
    for (const [name, follow] of Object.entries(FOLLOWS)) {
      const window = await browser.newPage({
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      window.on("pageerror", (e) => wrong.push(e.message));
      await window.addInitScript(installBridge, {
        past: [],
        sessions: [session("1", "Stop retries on cancel")],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        follows: [{ item: { organization: "shop", id: 9106 }, sessions: ["1"], at: Date.now(), follow }],
        said: { "1": [HELLO] },
      } satisfies BridgeData);
      await window.goto(url);
      await windowReady(window);
      await window.keyboard.press("Meta+1");
      await window.getByRole("button", { name: /^Send \d changes/ }).waitFor();
      await window.addScriptTag({ content: axe.source });
      for (const size of SIZES) {
        await window.setViewportSize(size);
        await window.screenshot({ path: resolve(shots, `${name}-${size.width}-${mode}.png`) });
        const results = (await window.evaluate("axe.run('.kd-follow')")) as axe.AxeResults;
        for (const v of results.violations)
          if (v.impact === "serious" || v.impact === "critical") wrong.push(`${name} ${size.width}: ${v.id}`);
      }
      await window.setViewportSize({ width: 1440, height: 900 });
      // Nothing here answers a move, so each line says that it didn't go out.
      // By key: a card that just came ignores a click, and this one may be that new.
      await window.getByRole("button", { name: /^Send \d changes/ }).press("Enter");
      await window.getByRole("button", { name: /^Try again/ }).waitFor();
      await window.screenshot({ path: resolve(shots, `${name}-failed-1440-${mode}.png`) });
      await window.close();
    }
    expect(wrong).toEqual([]);
  },
  60_000,
);
