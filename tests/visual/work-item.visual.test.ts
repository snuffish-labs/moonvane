import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { NearItem, Work, WorkItemDetails, WorkItemPerson } from "@moonvane/azure-devops/protocol";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";

/**
 * Opens the example items of the DevOps mockups (boards item, item-bug, item-task and item-thin) from My work in the
 * built window, screenshots each to dist/screenshots and runs axe over it.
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
const anna: WorkItemPerson = { name: "Anna L." };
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
      comments: [
        said(1, elif, "Two merchants wrote about this last week. It takes 20 seconds for the largest one.", 1),
      ],
    },
  ),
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
      work,
      items: Object.fromEntries(Object.values(ITEMS).map((item) => [item.id, item])),
      diffs: [],
    };
    const window = await browser.newPage({
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const wrong: string[] = [];
    window.on("pageerror", (e) => wrong.push(e.message));
    await window.addInitScript(installBridge, data);
    await window.goto(url);
    await windowReady(window);
    await window.keyboard.press("Meta+Shift+d");
    await window.addScriptTag({ content: axe.source });
    const check = async (name: string) => {
      const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
      for (const v of results.violations)
        if (v.impact === "serious" || v.impact === "critical")
          wrong.push(`${name}: ${v.id} ${v.nodes.map((n) => n.target).join(", ")}`);
    };
    await window.setViewportSize({ width: 3440, height: 1440 });
    await window.getByText("The customer is never charged twice").waitFor();
    // Text beside the list can be marked while the keys stay with the list.
    await window.getByText("When a card is declined for a temporary reason").click({ clickCount: 3 });
    expect(await window.evaluate(() => getSelection()?.toString())).toContain("When a card is declined");
    expect(await window.evaluate(() => document.activeElement?.textContent)).toBe(`${ITEMS.item.title} #9012`);
    await window.evaluate(() => getSelection()?.empty());
    await window.screenshot({ path: resolve(shots, `my-work-3440-${mode}.png`) });
    await check("my work");
    await window.setViewportSize({ width: 1440, height: 900 });
    for (const [name, item] of Object.entries(ITEMS)) {
      await window.getByRole("button", { name: item.title }).click();
      await window.getByRole("complementary", { name: "Details" }).waitFor({ state: "attached" });
      for (const size of SIZES) {
        await window.setViewportSize(size);
        await window.screenshot({ path: resolve(shots, `${name}-${size.width}-${mode}.png`) });
        const spills = await window.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (spills) wrong.push(`${name} is wider than ${size.width}`);
        await check(`${name} ${size.width}`);
      }
      await window.setViewportSize({ width: 1440, height: 900 });
      await window.keyboard.press("Escape");
    }
    await window.close();
    expect(wrong).toEqual([]);
  },
  60_000,
);
