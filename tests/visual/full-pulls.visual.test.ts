import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { notUnderlined } from "./underlined.js";
import { windowReady } from "./window-ready.js";

/**
 * Pull requests with a list as full as a real one: twice the boards' rows, with long titles and a long repository name.
 * Every row stays two lines, the title and what is under it, and nothing is cut off or pushed out. Screenshots go to dist/screenshots.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4189, strictPort: false },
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
const LONG = "and keep every total the same as before the change, also for the oldest orders";
const again = (p: InboxPull): InboxPull => ({
  ...p,
  id: p.id + 300,
  title: `${p.title} ${LONG}`,
  repository: "Shop.Payments.Gateway",
  repositoryId: "r-gateway",
  source: `again/${p.source}`,
});
const pulls = [...pullList(now), ...pullList(now).map(again)];
const data: BridgeData = {
  ...{ past: [], decisions: "[]", sessions: [], waiting: [], diffs: [] },
  inbox: { state: "synced", at: new Date(now - 60_000).toISOString(), pulls, failures: [], error: null },
};

it.concurrent.each([
  // `whole`: how many rows of the list show before you scroll.
  { width: 1000, height: 900, whole: 5 },
  { width: 1280, height: 900, whole: 10 },
  { width: 1440, height: 900, whole: 12 },
  { width: 1800, height: 1100, whole: 16 },
  { width: 2560, height: 1300, whole: 19 },
])("shows a full list at $width px with every row on two lines, in both themes", async ({ width, height, whole }) => {
  for (const colorScheme of ["dark", "light"] as const) {
    const page = await browser.newPage({
      viewport: { width, height },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    page.setDefaultTimeout(10_000);
    await page.addInitScript(installBridge, withEntries(data));
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+Shift+p");
    await page.locator(".kd-pulls .kd-list-title").first().waitFor();
    await page.screenshot({ path: resolve(shots, `full-pulls-${width}-${colorScheme}.png`) });
    const head = page.locator(".kd-pulls-head");
    expect(await head.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
    expect(await notUnderlined(head)).toEqual([]);
    const tops = await head.locator("> *").evaluateAll((all) =>
      all
        .filter((e) => e.clientHeight > 0)
        .map((e) => e.getBoundingClientRect())
        .map((r) => Math.round(r.top + r.height / 2)),
    );
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
    const rows = page.locator(".kd-pulls .kd-list-row:not(.kd-list-together)");
    const seen = await rows.evaluateAll((all) => {
      const list = all[0]?.closest(".kd-pulls-main")?.getBoundingClientRect();
      return all.map((r) => {
        const box = r.getBoundingClientRect();
        return {
          fold: r.matches(".kd-list-fold"),
          height: box.height,
          cut: r.scrollWidth > r.clientWidth,
          whole: list && box.bottom <= list.bottom,
        };
      });
    });
    // Two lines and their air, give or take what an icon in the second one adds. A folded group stays one line.
    expect(seen.filter((r) => !r.fold && (r.height < 50 || r.height > 53))).toEqual([]);
    expect(seen.filter((r) => r.fold && r.height > 36)).toEqual([]);
    expect(seen.filter((r) => r.cut)).toEqual([]);
    expect(seen.filter((r) => r.whole).length).toBeGreaterThanOrEqual(whole);
    // The titles keep the most room of what a row says.
    const [title] = await page.locator(".kd-pulls .kd-list-name").evaluateAll((all) => all.map((e) => e.clientWidth));
    expect(title).toBeGreaterThanOrEqual(200);
    await page.addScriptTag({ content: axe.source });
    // A string script: tests typecheck without the DOM lib's window.axe.
    const found = (await page.evaluate("axe.run('.kd-pulls')")) as axe.AxeResults;
    expect(found.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual(
      [],
    );
    await page.close();
  }
});

it("keeps the tabs and the buttons after them in the head of a narrow window", async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 900 }, colorScheme: "dark" });
  page.setDefaultTimeout(10_000);
  await page.addInitScript(installBridge, withEntries(data));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Control+Shift+p");
  const head = page.locator(".kd-pulls-head");
  await head.locator(".kd-tab").first().waitFor();
  expect(await head.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
  expect(await notUnderlined(head)).toEqual([]);
  await page.close();
});
