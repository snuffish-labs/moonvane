import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Browser } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { pastPlan } from "../../src/renderer/example/plans-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { brokenLabels } from "./labels.js";
import { launch } from "./pages.js";
import { notUnderlined } from "./underlined.js";
import { windowReady } from "./window-ready.js";

/** The head of a History with every filter in it, as after months of use. Screenshots go to dist/screenshots. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4196, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await launch();
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const now = Date.now();
const id = (i: number) => `0b4c3f9e-1d2a-4e5f-8a6b-${String(i).padStart(12, "0")}`;
const past = Array.from({ length: 150 }, (_, i) => ({
  ...{ sessionId: id(i), title: `Session ${i}`, cwd: "/Users/me/work/shop-web", lastModified: now - i * 3_600_000 },
  ...{ gitBranch: "main", screens: 1, decisions: 1, repository: "/Users/me/work/shop-web", place: null },
}));
const decision = {
  ...{ sessionId: id(0), id: "limit", topic: "Rate limiter", date: "2026-12-20", at: now, status: "active" },
  ...{ picked: ["Token bucket"], recommendation: null, options: [], comments: [], note: null, dsl: "", surface: null },
  data: {},
};
const running = {
  id: "1",
  title: "Session 1",
  cwd: "/Users/me/work/shop-web",
  state: "running" as const,
  startedAt: now,
};
const data: BridgeData = {
  ...{ past, sessions: [running], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  decisions: JSON.stringify([decision]),
  pastPlans: [{ ...pastPlan, ran: pastPlan.ran.map((r, i) => ({ ...r, session: id(i) })) }],
};
const screens = past.map((s) => ({ sessionId: s.sessionId, file: "surface", at: s.lastModified, surfaceId: "s" }));

/** With every filter in it, and with two: All and Archived. */
const few: BridgeData = {
  ...data,
  past: past.map((p) => ({ ...p, screens: 0, decisions: 0 })),
  decisions: "[]",
  pastPlans: [],
};

it.concurrent.each([
  // `oneRow`: the search stands beside the tabs, not over them.
  { width: 800, oneRow: false, tabs: 2 },
  { width: 900, oneRow: true, tabs: 2 },
  { width: 900, oneRow: false, tabs: 6 },
  { width: 1000, oneRow: false, tabs: 6 },
  { width: 1280, oneRow: true, tabs: 6 },
  { width: 1440, oneRow: true, tabs: 6 },
  { width: 2560, oneRow: true, tabs: 6 },
])(
  "underlines the picked one of $tabs filters on the head's edge at $width px, in both themes",
  async ({ width, oneRow, tabs: filters }) => {
    for (const colorScheme of ["dark", "light"] as const) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      page.setDefaultTimeout(10_000);
      await page.addInitScript(installBridge, withEntries(filters === 6 ? data : few));
      await page.goto(url);
      await windowReady(page);
      await page.evaluate(`moonvane.history.screens = async () => ${JSON.stringify(filters === 6 ? screens : [])};
      moonvane.history.archived = async () => ${JSON.stringify([id(149)])};`);
      await page.keyboard.press("Meta+y");
      await page.getByText(/^Archived · 1$/).waitFor();
      await page.screenshot({ path: resolve(shots, `full-history-${filters}-${width}-${colorScheme}.png`) });
      const head = page.locator(".kd-history-head");
      expect(await head.locator(".kd-tab").count()).toBe(filters);
      expect(await notUnderlined(head)).toEqual([]);
      expect(await head.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
      expect(await brokenLabels(page)).toEqual([]);
      const find = await head.locator(".kd-history-find").boundingBox();
      const tabs = await head.locator(".kd-tab-strip").boundingBox();
      if (!find || !tabs) throw new Error("The head has no search or no tabs");
      expect(find.y + find.height > tabs.y).toBe(oneRow);
      await page.close();
    }
  },
);

it("leaves the rows far from the view out of the page's layout, at the height they have", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript(installBridge, withEntries(few));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("ControlOrMeta+y");
  const rows = page.locator(".kd-history-list .kd-list-rows > li");
  await expect.poll(() => rows.count()).toBe(past.length);
  const [laidOut, held, whole] = await page.locator(".kd-history-list").evaluate((list) => {
    const all = [...list.querySelectorAll<HTMLElement>(".kd-list-rows > li")];
    const shown = all.filter((row) => row.firstElementChild?.checkVisibility({ contentVisibilityAuto: true })).length;
    const before = list.scrollHeight;
    for (const row of all) row.style.contentVisibility = "visible";
    return [shown, before, list.scrollHeight];
  });
  expect(laidOut).toBeLessThan(100);
  expect(held).toBe(whole);
  await page.close();
});
