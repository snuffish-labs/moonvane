import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionFolder, WorktreeOffer } from "../../src/main/sessions/session-folder.js";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";
import { cartFolder, cartHello } from "./cart.js";
import { brokenLabels } from "./labels.js";
import { settingsStub } from "./settings-bridge.js";
import { sideBySide } from "./side-by-side.js";

/** The worktree part of `npm run compare`: a session in a worktree of its own, from New session on, beside the WT boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let base: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4420, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  base = local;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const now = new Date().setHours(10, 30, 0, 0);
const HOUR = 3_600_000;
const WEB = "/Users/me/work/shop-web";
const NOTES = "/Users/me/work/notes-app";
const sessions = [
  {
    title: "Cart total rounding",
    cwd: "/Users/me/Library/Application Support/MoonVane/worktrees/shop-web-1a2b3c4d/round-the-order-total-once",
    worktreeOf: { checkout: WEB, folder: WEB },
    branch: { name: "round-the-order-total-once", pushed: false },
    workLeft: { files: 5, commits: 1 },
  },
  { title: "Fix sheet height", cwd: "/Users/me/Projects/visual-companion" },
  { title: "Search filters", cwd: WEB },
].map((s, i) => ({ ...s, id: String(i + 1), state: "running" as const, startedAt: now - HOUR }));
const offer: WorktreeOffer = {
  always: false,
  beside: ["3"],
  brings: { names: [], more: 0 },
  misses: { names: [".env", "node_modules"], more: 0 },
};
const folder: SessionFolder = { ...cartFolder(now), worktree: offer };
const clean: SessionFolder = { ...folder, uncommitted: 0, files: [] };
const data: BridgeData = {
  ...{ waiting: [], inbox: { state: "signed-out" }, diffs: [], sessions: sessions.slice(1), folder },
  past: [WEB, NOTES].map((cwd, i) => ({
    sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2${i}`,
    title: "Earlier work",
    lastModified: now - (i + 1) * HOUR,
    ...{ cwd, repository: cwd, gitBranch: "main", screens: 0, decisions: 0 },
  })),
  openPlans: [
    { name: "Checkout rewrite", phases: 5, next: { number: 3, name: "Order emails" } },
    { name: "Move to Node 26", phases: 3, next: { number: 1, name: "Update the build" } },
  ].map((plan) => ({ ...plan, file: `${WEB}/docs/plans/${plan.name}.md` })),
};
const works = { "3": [cartHello(now, true)] };

const GOAL = "Round the order total once, on the order and not on every line.";
const newIn = async (page: Page, name: string, text: string) => {
  await page.keyboard.press("Meta+n");
  await page.keyboard.press("Meta+o");
  await page.getByRole("menuitem", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("textbox", { name: "Message Claude" }).fill(text);
  await page.mouse.move(0, 0);
};
const where = async (page: Page) => {
  await page.getByRole("button", { name: /^Where it runs/ }).click();
  // The rows come a moment after the menu, and the last of them says they are all there.
  await page
    .getByRole("menu", { name: "Where it runs" })
    .getByRole("menuitem", { name: /^Run as phases/ })
    .waitFor();
};

const WINDOW: { board: string; data: BridgeData; open: (page: Page) => Promise<void> }[] = [
  {
    board: "WT-off",
    data,
    open: async (page) => {
      await newIn(page, "shop-web", GOAL);
      await where(page);
    },
  },
  {
    board: "WT-on",
    data,
    open: async (page) => {
      await newIn(page, "shop-web", GOAL);
      await page.keyboard.press("Meta+t");
      await page.getByText(/^Not in the worktree/).waitFor();
    },
  },
  {
    board: "WT-suggests",
    data: { ...data, folder: clean, said: works },
    open: async (page) => {
      await newIn(page, "shop-web", GOAL);
      await page.getByText(/^Search filters is working/).waitFor();
    },
  },
  {
    board: "WT-cant",
    data: {
      ...data,
      folder: {
        ...{ ...clean, earlier: 0, last: null, worktree: { ...offer, cant: "notes-app has no commit yet." } },
        cloud: {
          refused: "A cloud session clones from GitHub or Azure DevOps, and this folder has no origin.",
        },
      },
    },
    open: async (page) => {
      await newIn(page, "notes-app", "Set up the project with a test runner.");
      await where(page);
    },
  },
  {
    board: "WT-phases",
    data: { ...data, folder: clean },
    open: async (page) => {
      await newIn(page, "shop-web", "");
      await page.keyboard.press("Meta+t");
      await where(page);
      await page.keyboard.press("p");
      await page.getByText(/^Phases run in shop-web itself/).waitFor();
    },
  },
  {
    board: "WT-session",
    data: { ...data, sessions, said: { "1": [cartHello(now, false)], ...works } },
    open: async (page) => {
      await page.keyboard.press("Meta+1");
      await page.locator(".kd-crumb-place", { hasText: "shop-web @" }).waitFor();
    },
  },
];

async function check(page: Page, board: string, mode: string, width: number, height: number) {
  expect(await brokenLabels(page)).toEqual([]);
  await page.addScriptTag({ content: axe.source });
  const results = (await page.evaluate("axe.run(document.body)")) as axe.AxeResults;
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  const name = `${board}-${mode}`;
  const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`) });
  const render = readFileSync(resolve(boards, `${name}.png`));
  await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${name}.png`), width, height);
  await page.close();
}
const looks = (mode: "mocha" | "latte") => ({
  colorScheme: mode === "mocha" ? ("dark" as const) : ("light" as const),
  reducedMotion: "reduce" as const,
  // The boards are drawn on a Mac.
  userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  locale: "en-GB",
});

describe.each(["mocha", "latte"] as const)("a worktree of its own beside its boards in %s", (mode) => {
  it.each(WINDOW)("writes $board", async ({ board, data, open }) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ...looks(mode) });
    await page.clock.install({ time: now });
    await page.addInitScript(() => localStorage.setItem("moonvane.size.sidebar", "256"));
    await page.addInitScript(installBridge, data);
    await page.goto(new URL("index.html", base).href);
    await windowReady(page);
    await open(page);
    await check(page, board, mode, 1440, 900);
  });

  it("writes WT-setting", async () => {
    const page = await browser.newPage({ viewport: { width: 1120, height: 800 }, ...looks(mode) });
    await page.addInitScript(settingsStub);
    await page.goto(new URL("settings.html", base).href);
    await page.getByRole("button", { name: "Projects", exact: true }).click();
    await page.getByRole("button", { name: "Change shop-api" }).click();
    await check(page, "WT-setting", mode, 1120, 800);
  });
});
