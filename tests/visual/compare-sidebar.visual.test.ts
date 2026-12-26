import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { railData } from "../../src/renderer/example/rail-data.js";
import { pickMore } from "./more.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/**
 * The full sidebar's part of `npm run compare`: a coordinator with six sessions and six other workspaces, with More at
 * the foot, beside the SM boards, which are the left 400px of the window.
 */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4430, strictPort: false },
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

const LED: readonly [title: string, branch: string, done: boolean][] = [
  ["Money two decimals", "money", true],
  ["Date filter includes end date", "date-filter", true],
  ["Slug helper", "slug", true],
  ["Clamp helper", "clamp", false],
  ["Report export", "export", false],
  ["Dependency upgrade", "upgrade", false],
];

const usage = {
  ...{ model: "claude-opus-5-5", context: null, costUsd: 0, turns: 1, lastTurnMs: null },
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  rateLimits: [
    { window: "five_hour", utilization: 34, resetsAt: Date.now() / 1000 + 7200, status: "allowed" },
    { window: "seven_day", utilization: 61, resetsAt: Date.now() / 1000 + 300_000, status: "allowed" },
  ],
};

function sidebarData(): BridgeData {
  const plain = railData(6);
  const about = { cwd: "/Users/me/code/shop-web", state: "running" as const, startedAt: Date.now() };
  const led = LED.map(([title, branch, done], i) => ({
    ...{ ...about, id: `m${i}`, title, startedBy: "co", branch: { name: `lanes/${branch}`, pushed: false } },
    ...(done ? { done: true as const } : {}),
  }));
  const co = { ...about, id: "co", title: "Coordinator · shop-web", coordinator: { mode: null, model: null } };
  const sessions = [co, ...led, ...plain.sessions];
  const working = ["m3", "m4", "m5", "2"];
  const hello = (id: string) => ({
    ...(plain.said?.["2"]?.[0] as object),
    threadId: id,
    cards: [],
    busy: working.includes(id),
  });
  const tabs: [string, ...string[]] = ["co", ...led.map((s) => s.id)];
  return {
    ...plain,
    sessions,
    waiting: [],
    said: Object.fromEntries(sessions.map((s) => [s.id, [{ ...hello(s.id), usage }]])),
    workspaces: [
      { id: "led", root: { kind: "pane", id: "l", tabs, active: "co" }, focus: "co" },
      ...plain.sessions.map(({ id }) => ({
        ...{ id: `w${id}`, focus: id },
        root: { kind: "pane" as const, id: `p${id}`, tabs: [id] as [string], active: id },
      })),
    ],
  };
}

async function open(mode: "mocha" | "latte", rail = false): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    // The boards are drawn on a Mac.
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, sidebarData());
  if (rail) await page.addInitScript(() => localStorage.setItem("moonvane.sidebar.rail", "true"));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+1");
  await page.locator('.kd-session[aria-current="true"]').waitFor();
  return page;
}

const more = (page: Page) => page.getByRole("button", { name: "More", exact: true });

describe.each(["mocha", "latte"] as const)("the sidebar beside its boards, in %s", (mode) => {
  it.each(["SM-foot", "SM-menu", "SM-rail"] as const)("looks as %s", async (board) => {
    const page = await open(mode, board === "SM-rail");
    if (board === "SM-menu") {
      await more(page).click();
      await page.keyboard.press("Home");
      await page.getByRole("menuitem", { name: /^History/ }).waitFor();
    }
    const name = `${board}-${mode}`;
    const clip = { x: 0, y: 0, width: 400, height: 800 };
    const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
    const list = await page.locator(".kd-sidebar-list").evaluate((el) => el.clientHeight);
    expect(list).toBeGreaterThanOrEqual(board === "SM-rail" ? 510 : 545);
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-sidebar')")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(page, name, drawn, build, resolve(out, `${name}.png`), 400, 800);
    await page.close();
  });
});

it("walks past More with the arrows, opens it with Enter, and leaves the focus where the keys go on", async () => {
  const page = await open("mocha");
  const focused = () => page.evaluate(() => document.activeElement?.textContent ?? "");
  await more(page).focus();
  await page.keyboard.press("ArrowUp");
  expect(await focused()).toContain("Upgrade dependencies");
  await page.keyboard.press("ArrowDown");
  expect(await focused()).toBe("More");
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: /^History/ }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
  expect(await focused()).toBe("More");
  await pickMore(page, "Tour");
  await page.getByRole("navigation", { name: "Features" }).waitFor();
  // The Tour has the focus, so its own keys work at once.
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest(".kd-sidebar") === null)).toBe(true);
  await page.keyboard.press("Escape");
  await more(page).waitFor();
  await pickMore(page, "History");
  await page.getByRole("heading", { name: "History" }).waitFor();
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest("main") !== null)).toBe(true);
  await page.close();
});

it("closes More when a key it shows is pressed over it, and the view that opens has the keys", async () => {
  const page = await open("mocha");
  const menu = page.getByRole("menu");
  await more(page).click();
  await menu.waitFor();
  await page.keyboard.press("Meta+y");
  await page.getByRole("heading", { name: "History" }).waitFor();
  await menu.waitFor({ state: "hidden" });
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest("main") !== null)).toBe(true);
  await more(page).click();
  await menu.waitFor();
  await page.keyboard.press("Meta+Shift+B");
  await page.locator('.kd-window[data-rail="true"]').waitFor();
  await menu.waitFor({ state: "hidden" });
  await page.close();
});

const PLATFORMS = { mac: "Macintosh; Intel Mac OS X 10_15_7", windows: "Windows NT 10.0; Win64; x64" };

it.each(([200, 240, 400] as const).flatMap((width) => (["mac", "windows"] as const).map((on) => [width, on] as const)))(
  "keeps its lines inside a sidebar %i px wide, on %s",
  async (width, on) => {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      userAgent: `Mozilla/5.0 (${PLATFORMS[on]})`,
    });
    const data = sidebarData();
    // At noon, since just after midnight the line also says "yesterday", which takes a second line.
    const noon = new Date().setHours(12, 0, 0, 0);
    await page.clock.setFixedTime(noon);
    const sinceLooked = { added: 195, removed: 25, turns: 0, at: noon - 40 * 60_000 };
    const sessions = data.sessions?.map((s) => (s.id === "1" ? { ...s, sinceLooked } : s)) ?? [];
    await page.addInitScript(installBridge, { ...data, sessions });
    await page.addInitScript((w) => localStorage.setItem("moonvane.size.sidebar", String(w)), width);
    await page.goto(url);
    await windowReady(page);
    const nav = page.locator(".kd-sidebar");
    await expect.poll(() => nav.evaluate((el) => el.getBoundingClientRect().width)).toBe(width);
    expect(await nav.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    const { x = 0, width: wide = 0 } = (await page.locator(".kd-sidebar-new").boundingBox()) ?? {};
    expect(x + wide).toBeLessThan(width);
    // One line of small caps with its padding.
    expect((await page.locator(".kd-sidebar-moved").boundingBox())?.height).toBeLessThan(30);
    await page.screenshot({
      path: resolve(out, "build", `sidebar-${width}-${on}.png`),
      clip: { x: 0, y: 0, width: 420, height: 800 },
    });
    await page.close();
  },
);
