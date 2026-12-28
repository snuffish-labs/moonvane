import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Discussion, Discussions, Work, WorkItemDetails, WorkItemRow } from "@moonvane/azure-devops/protocol";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { windowReady } from "./window-ready.js";

/**
 * The dividers of History, the pull request list and Work in the built window: each dragged past both its ends, and
 * gone where its panels stack or stand alone. Screenshots of both ends go to dist/screenshots.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4188, strictPort: false },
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
const at = new Date(now - 60_000).toISOString();
const TITLE = "Retry declined card payments";
const row: WorkItemRow = {
  ...{ organization: "shop", project: "Payments", id: 9012, type: "User Story", title: TITLE, state: "Active" },
  ...{ category: "inProgress", sprint: "Payments\\Sprint 51", changed: at },
  url: "https://dev.azure.com/shop/Payments/_workitems/edit/9012",
};
const details: WorkItemDetails = {
  ...{ organization: "shop", project: "Payments", id: 9012, type: "User Story", title: TITLE, state: "Active" },
  ...{ category: "inProgress", sprint: "Payments\\Sprint 51", rev: 3, url: row.url, assigned: null },
  createdBy: { name: "Anna L." },
  description: { format: "markdown", text: "Try the card again for a while before we give up." },
  ...{ criteria: null, steps: null, severity: null, foundIn: null, remaining: 8, failed: null, morePulls: 0 },
  ...{ comments: [], branches: [], pulls: [], attachments: [] },
  related: { parent: null, children: [] },
};
const said = { id: 1, author: { name: "Anna L." }, created: at };
const thread: Discussion = {
  ...{ organization: "shop", project: "Payments", id: 9012, type: "User Story", title: TITLE, url: row.url },
  ...{ waits: "you", mention: "new", with: said.author },
  comment: { ...said, text: "In which language?" },
  comments: [{ ...said, text: { format: "markdown", text: "In which language?" }, edited: false }],
};
const read = { at, failures: [], error: null, signInRefused: false, offline: false, next: null } as const;
const work: Work = { state: "synced", items: [row], ...read, failures: [] };
const discussions: Discussions = { state: "synced", items: [thread], ...read, failures: [] };
const data: BridgeData = {
  past: [
    {
      ...{
        sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
        title: "Docs screenshots",
        cwd: "/Users/me/work/shop-web",
      },
      ...{ lastModified: now - 24 * 60_000, gitBranch: "main", screens: 0, decisions: 0 },
      repository: "/Users/me/work/shop-web",
      place: null,
    },
  ],
  decisions: "[]",
  sessions: [],
  waiting: [],
  inbox: { state: "synced", at, pulls: pullList(now), failures: [], error: null },
  work,
  discussions,
  items: { 9012: details },
  diffs: [],
};

/** The view beside the sidebar is 240px less than the window. */
it.each([
  {
    name: "history",
    what: "history list",
    open: (p: Page) => p.keyboard.press("Meta+y"),
    panel: ".kd-history-main",
    size: [1440, 900],
    // 400px, and all but the preview's 400.
    ends: [400, 800],
    alone: [900, 900],
  },
  {
    name: "devops-threads",
    what: "threads list",
    open: async (p: Page) => {
      await p.keyboard.press("Meta+Shift+d");
      await p.getByRole("tab", { name: /^Threads/ }).click();
    },
    panel: ".kd-threads-list",
    size: [1440, 900],
    ends: [360, 780],
    alone: null,
  },
  {
    name: "devops-item",
    what: "details",
    open: async (p: Page) => {
      await p.keyboard.press("Meta+Shift+d");
      await p.getByRole("button", { name: TITLE }).press("Enter");
    },
    panel: ".kd-item-rail",
    size: [1440, 900],
    // To the left it grows.
    ends: [480, 240],
    alone: [900, 900],
  },
  {
    name: "devops-work",
    what: "my work",
    open: (p: Page) => p.keyboard.press("Meta+Shift+d"),
    panel: ".kd-work-page",
    size: [2240, 1200],
    ends: [600, 1400],
    alone: [1440, 900],
  },
  {
    name: "pull-list",
    what: "pull request list",
    open: (p: Page) => p.keyboard.press("Meta+Shift+p"),
    panel: ".kd-pulls-main",
    size: [2240, 1200],
    ends: [800, 1300],
    alone: [1440, 900],
  },
] as const)("drags the $what between its ends, and has no divider where it doesn't share the view", async (view) => {
  const [width, height] = view.size;
  const page = await browser.newPage({
    viewport: { width, height },
    colorScheme: "dark",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(installBridge, withEntries(data));
  await page.goto(url);
  await windowReady(page);
  await view.open(page);
  const divider = page.getByRole("separator", { name: new RegExp(`^Resize ${view.what}`) });
  const wide = () => page.locator(view.panel).evaluate((e) => Math.round(e.getBoundingClientRect().width));
  const drag = async (to: number) => {
    const box = await divider.boundingBox();
    if (!box) throw new Error("The divider isn't shown");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(to, height / 2, { steps: 4 });
    await page.mouse.up();
  };
  await divider.waitFor();
  const usual = await wide();
  for (const [i, to] of [241, width - 1].entries()) {
    await drag(to);
    expect(await wide()).toBe(view.ends[i]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await page.screenshot({ path: resolve(shots, `divider-${view.name}-${i === 0 ? "left" : "right"}.png`) });
  }
  await divider.dblclick();
  expect(await wide()).toBe(usual);
  if (view.alone) {
    await page.setViewportSize({ width: view.alone[0], height: view.alone[1] });
    await expect.poll(() => divider.isVisible()).toBe(false);
  }
  await page.close();
  expect(errors).toEqual([]);
});
