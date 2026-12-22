import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type {
  Builds,
  Discussion,
  Discussions,
  ItemComment,
  Work,
  WorkItemPerson,
} from "@moonvane/azure-devops/protocol";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";

/**
 * Opens Needs you with the new mentions and a failed build of the DevOps mockups (boards needs-you, needs-you-build) in the built window, screenshots it to
 * dist/screenshots and runs axe over it.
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

/** Of board needs-you-build. */
const builds: Builds = {
  state: "synced",
  ...read,
  failures: [],
  items: [
    {
      ...{
        organization: "shop",
        project: "Payments",
        repositoryId: "r1",
        repository: "api",
        id: 5,
        pipeline: "refunds",
        items: [],
        pull: 1468,
      },
      branch: "feature/9052-mask-logs",
      commit: "a".repeat(40),
      finished: new Date(now - HOUR / 2).toISOString(),
      url: "https://dev.azure.com/shop/Payments/_build/results?buildId=5",
      step: {
        name: "npm test",
        log: [
          "$ npm test -- log-scan",
          "✗ no log line holds card digits",
          '  refundWebhook.ts:88  "refund for card 455701…"',
          "41 passed, 1 failed",
          "##[error]Process completed with exit code 1.",
        ].join("\n"),
        cut: true,
        page: "&view=logs",
      },
      cause: {
        state: "read",
        cause: {
          title: "a test found card digits in the log",
          why: "The webhook’s error path logs the whole answer from the card provider. Your mask is only on the normal path.",
        },
      },
    },
  ],
};

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "brings the new mentions to Needs you, and opens their items from there (%s)",
  async (mode, colorScheme) => {
    const window = await browser.newPage({
      ...{ colorScheme, reducedMotion: "reduce", viewport: { width: 1440, height: 900 } },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await window.addInitScript(installBridge, {
      past: [],
      decisions: "[]",
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work,
      discussions: discussions(THREADS),
      builds,
      diffs: [],
    } satisfies BridgeData);
    await window.goto(url);
    await windowReady(window);
    await window.keyboard.press("Meta+0");
    await window.getByRole("heading", { name: /^Should the email/ }).waitFor();
    await window.addScriptTag({ content: axe.source });
    for (const width of [1440, 900]) {
      await window.setViewportSize({ width, height: 900 });
      await window.screenshot({ path: resolve(shots, `needs-you-mentions-${width}-${mode}.png`) });
    }
    const clean = async () => {
      const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    };
    await clean();
    // A failed build stands after them.
    for (let i = 0; i < THREADS.length; i++) await window.keyboard.press("j");
    await window.getByRole("heading", { name: "The build failed: a test found card digits in the log" }).waitFor();
    for (const width of [1440, 900]) {
      await window.setViewportSize({ width, height: 900 });
      await window.screenshot({ path: resolve(shots, `needs-you-build-${width}-${mode}.png`) });
    }
    await clean();
    // Skip wraps to the first.
    await window.keyboard.press("s");
    await window.getByRole("heading", { name: /^Should the email/ }).waitFor();
    // ⌘J walks the mentions too, and ↵ opens the item with Threads behind it.
    await window.keyboard.press("Meta+j");
    await window.getByRole("heading", { name: /^Can I clean the logs/ }).waitFor();
    await window.keyboard.press("Enter");
    await window.getByRole("region", { name: "#9052" }).waitFor();
    await window.keyboard.press("Escape");
    await window.getByRole("tab", { name: "Threads, 3", selected: true }).waitFor();
    await window.getByRole("region", { name: /^Refund webhook/ }).waitFor();
    await window.close();
  },
);
