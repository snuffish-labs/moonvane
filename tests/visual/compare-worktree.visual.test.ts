import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";
import { cartHello } from "./cart.js";
import { brokenLabels } from "./labels.js";
import { sideBySide } from "./side-by-side.js";

/** The worktree part of `npm run compare`: a session in a worktree of its own, beside its board. */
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
const data: BridgeData = {
  ...{ past: [], waiting: [], inbox: { state: "signed-out" }, diffs: [], sessions },
  said: { "1": [cartHello(now, false)], "3": [cartHello(now, true)] },
};

describe("a session in a worktree of its own beside its board", () => {
  it.each(["mocha", "latte"] as const)("writes WT-session in %s", async (mode) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: mode === "mocha" ? "dark" : "light",
      reducedMotion: "reduce",
      // The boards are drawn on a Mac.
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      locale: "en-GB",
    });
    await page.clock.install({ time: now });
    await page.addInitScript(() => localStorage.setItem("moonvane.size.sidebar", "256"));
    await page.addInitScript(installBridge, data);
    await page.goto(new URL("index.html", base).href);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.locator(".kd-crumb-place", { hasText: "shop-web @ round-the-order-total-once" }).waitFor();
    expect(await brokenLabels(page)).toEqual([]);
    const build = await page.screenshot({ path: resolve(out, "build", `WT-session-${mode}.png`) });
    const render = readFileSync(resolve(boards, `WT-session-${mode}.png`));
    await sideBySide(page, `WT-session · ${mode}`, render, build, resolve(out, `WT-session-${mode}.png`));
    await page.close();
  });
});
