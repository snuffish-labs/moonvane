import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Discussion, Discussions, ItemComment, Work, WorkItemPerson } from "@moonvane/azure-devops/protocol";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { details } from "../renderer/devops/work-item-details.js";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";

/**
 * Opens the example discussions of the DevOps mockups (boards threads and threads-empty) in the built window,
 * screenshots them to dist/screenshots and runs axe over them.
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

const HOUR = 3_600_000;
const now = Date.now();
const you: WorkItemPerson = { name: "Sam N.", you: true };
const anna: WorkItemPerson = { name: "Anna L." };
const jonas: WorkItemPerson = { name: "Jonas B." };
const mikael: WorkItemPerson = { name: "Mikael R." };
const sara: WorkItemPerson = { name: "Sara K." };
const elif: WorkItemPerson = { name: "Elif D." };

const thread = (
  id: number,
  waits: Discussion["waits"],
  title: string,
  said: [author: WorkItemPerson, text: string, hours: number][],
): Discussion => {
  const comments = said.map(
    ([author, text, hours], i): ItemComment => ({
      id: i + 1,
      author,
      text: { format: "markdown", text },
      created: new Date(now - hours * HOUR).toISOString(),
      edited: false,
    }),
  );
  const last = comments.at(-1) as ItemComment;
  return {
    ...{ organization: "shop", project: "Payments", id, type: "User Story", title, comments, waits },
    with: comments.findLast((c) => !c.author.you)?.author ?? you,
    comment: { id: last.id, author: last.author, text: last.text.text, created: last.created },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    mention: waits === "you" ? "new" : null,
  };
};

const THREADS = [
  thread(9012, "you", "Retry declined card payments before the order is cancelled", [
    [jonas, "Can the number of tries be a setting? Support will ask for it.", 146],
    [you, "Yes, it is one now.", 144],
    [mikael, "Texts for the email are in the sheet, all three languages.", 98],
    [
      anna,
      "Should the email go out in the customer’s language or in the shop’s? Mikael has the texts in Swedish, Finnish and German.",
      2,
    ],
  ]),
  thread(9052, "you", "Refund webhook writes the first six digits of the card to the log", [
    [you, "The fix is in review.", 5],
    [sara, "Can I clean the logs before your fix is in, or do new lines come after me?", 3],
  ]),
  thread(9055, "you", "Alert on-call when the retry queue stands still", [
    [jonas, "Is 15 minutes right for the alert, or do we get woken for nothing at night?", 25],
  ]),
  thread(9040, "others", "Move the monthly payout report to the new ledger", [
    ...Array.from({ length: 33 }, (_, i): [WorkItemPerson, string, number] => [
      i % 2 ? anna : jonas,
      "The old report rounds each line, the ledger rounds the payout. We could keep the ledger’s way and show the difference on a line of its own.",
      200 - i,
    ]),
    [you, "Can two of these tasks move to Jonas so the report makes Friday?", 26],
  ]),
  thread(9031, "others", "Saved cards for returning customers", [
    [mikael, "Legal reads the privacy text now.", 120],
    [you, "Has legal answered about the privacy text?", 97],
  ]),
  thread(9047, "nobody", "Show VAT per line on the receipt email", [
    [mikael, "Agreed: round once per order, then share what is left over.", 49],
  ]),
  thread(8977, "nobody", "Refund part of an order from the admin", [
    [elif, "Shipped on Wednesday. Support has the guide.", 122],
  ]),
];

const read = {
  at: new Date(now).toISOString(),
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
} as const;
const work: Work = { state: "synced", items: [], ...read, failures: [] };
const discussions = (items: Discussion[]): Discussions => ({ state: "synced", items, ...read, failures: [] });

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "shows the discussions in %s, from 900 px to ultrawide, without a serious axe issue",
  async (mode, colorScheme) => {
    const wrong: string[] = [];
    for (const [name, items] of [
      ["threads", THREADS],
      ["threads-empty", []],
    ] as const) {
      const data: BridgeData = {
        past: [],
        decisions: "[]",
        sessions: [],
        waiting: [],
        inbox: { state: "signed-out" },
        work,
        discussions: discussions([...items]),
        diffs: [],
      };
      const window = await browser.newPage({
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      window.on("pageerror", (e) => wrong.push(e.message));
      await window.addInitScript(installBridge, data);
      await window.goto(url);
      await windowReady(window);
      await window.keyboard.press("Meta+Shift+d");
      await window.getByRole("tab", { name: /^Threads/ }).waitFor();
      // Past the sprint.
      await window.keyboard.press("Tab");
      await window.keyboard.press("Tab");
      await window.getByRole("tab", { name: /^Threads/, selected: true }).waitFor();
      await window.addScriptTag({ content: axe.source });
      for (const [width, height] of [
        [900, 1000],
        [1440, 900],
        [3440, 1440],
      ] as const) {
        await window.setViewportSize({ width, height });
        await window.screenshot({ path: resolve(shots, `${name}-${width}-${mode}.png`) });
        const spills = await window.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (spills) wrong.push(`${name} is wider than ${width}`);
        const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
        for (const v of results.violations)
          if (v.impact === "serious" || v.impact === "critical")
            wrong.push(`${name} ${width}: ${v.id} ${v.nodes.map((n) => n.target).join(", ")}`);
      }
      await window.close();
    }
    expect(wrong).toEqual([]);
  },
  60_000,
);

it("shows the end of a long discussion, and pages through it with the focus in the list", async () => {
  const window = await browser.newPage({ viewport: { width: 1440, height: 560 } });
  await window.addInitScript(installBridge, {
    past: [],
    decisions: "[]",
    sessions: [],
    waiting: [],
    inbox: { state: "signed-out" },
    work,
    discussions: discussions(THREADS),
    diffs: [],
  } satisfies BridgeData);
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Control+Shift+d");
  await window.getByRole("tab", { name: /^Threads/ }).click();
  await window.getByRole("button", { name: "Move the monthly payout report" }).click();
  const said = window.getByRole("list", { name: "Discussion" });
  const top = () => said.evaluate((e) => [e.scrollTop, e.scrollHeight - e.clientHeight] as const);
  const [end, most] = await top();
  expect(most).toBeGreaterThan(100);
  expect(end).toBeCloseTo(most, -1);
  // Narrower, its text takes more lines.
  await window.setViewportSize({ width: 900, height: 560 });
  await expect.poll(async () => (await top())[1]).toBeGreaterThan(most);
  await expect.poll(async () => (await top()).reduce((is, max) => max - is)).toBeLessThan(2);
  await window.setViewportSize({ width: 1440, height: 560 });
  // A click in its text leaves the list its keys.
  await said.getByText("Can two of these tasks").click();
  await window.keyboard.press("k");
  await window.getByRole("region", { name: "Alert on-call" }).waitFor();
  await window.keyboard.press("j");
  await window.getByRole("region", { name: "Move the monthly payout report" }).waitFor();
  await window.keyboard.press("PageUp");
  await expect.poll(async () => (await top())[0]).toBeLessThan(end - 100);
  await window.close();
});

const SUMMARY =
  "Agreed: the new report uses the ledger’s dates, and finance keeps the old one for a year. Dropped: a PDF version. Still open: who tells the auditors, asked by Anna on 12 Jan and never answered.";
const DRAFT = {
  after: 4,
  from: "orders.ts:18",
  text: "In the customer’s. The order keeps the language they checked out in, so the email uses that and falls back to the shop’s.",
};

it("shows a reply to the discussion that waits", async () => {
  const items = Object.fromEntries(THREADS.map(({ id, title, comments }) => [id, details(id, { title, comments })]));
  for (const colorScheme of ["dark", "light"] as const) {
    const window = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
    await window.addInitScript(installBridge, {
      past: [],
      decisions: "[]",
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work,
      discussions: discussions(THREADS),
      items,
      drafts: { 9012: DRAFT },
      summaries: { 9040: SUMMARY },
      diffs: [],
    } satisfies BridgeData);
    await window.goto(url);
    await windowReady(window);
    await window.keyboard.press("Control+Shift+d");
    await window.getByRole("tab", { name: /^Threads/ }).click();
    const mode = colorScheme === "dark" ? "mocha" : "latte";
    await window.getByRole("button", { name: "Draft with Claude" }).waitFor();
    await window.keyboard.press("d");
    await window.getByText("Claude's draft").waitFor();
    await window.screenshot({ path: resolve(shots, `threads-draft-1440-${mode}.png`) });
    await window.addScriptTag({ content: axe.source });
    const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
    await window.keyboard.press("e");
    const post = window.getByRole("button", { name: "Post to #9012" });
    await expect.poll(() => post.isEnabled()).toBe(true);
    // All of it shows without scrolling to it.
    const [button, foot] = await Promise.all([post.boundingBox(), window.locator(".kd-work-foot").boundingBox()]);
    expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThan(foot?.y ?? 0);
    await window.screenshot({ path: resolve(shots, `threads-reply-1440-${mode}.png`) });
    await window.getByRole("button", { name: "Move the monthly payout report" }).click();
    await window.getByText("in short. Only you see it.").waitFor();
    await window.screenshot({ path: resolve(shots, `threads-more-1440-${mode}.png`) });
    await window.close();
  }
});
