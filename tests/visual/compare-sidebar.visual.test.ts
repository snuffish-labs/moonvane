import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import type { Browser, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { railData } from "../../src/renderer/example/rail-data.js";
import { doneWith } from "../../src/renderer/example/sidebar-data.js";
import { pickMore } from "./more.js";
import { launch } from "./pages.js";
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
  browser = await launch();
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
  const co = {
    ...about,
    id: "co",
    title: "Coordinator · shop-web",
    link: "a7d20c4e",
    coordinator: { mode: null, model: null },
  };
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

/** Sessions that others were started from: five levels deep, two side by side, and one folded over one that needs you. */
function treeData(): BridgeData {
  const plain = railData(1);
  const now = Date.now();
  const at = (minutes: number) => ({ state: "running" as const, startedAt: now - minutes * 60_000 - 30_000 });
  const of = (id: string) => ({ name: "team-review", of: `link-${id}` });
  const web = "/Users/me/work/shop-web";
  const session = (id: string, title: string, minutes: number, more: object = {}) => ({
    ...{ ...at(minutes), id, title, cwd: web, link: `link-${id}`, activeAt: now - minutes * 60_000 - 30_000 },
    ...more,
  });
  const review = (id: string, over: string, title: string, minutes: number, more: object = {}) =>
    session(id, `team-review ${title}`, minutes, { skill: of(over), childOf: over, ...more });
  const sessions = [
    session("a", "Account header", 120),
    review("a1", "a", "Account header", 120),
    session("b", "Account header (2)", 60, { childOf: "a" }),
    review("b1", "b", "Account header (2)", 60),
    session("c", "Account header (3)", 20, { childOf: "b" }),
    review("c1", "c", "Account header (3)", 2),
    session("d", "Account header (4)", 8, { childOf: "c" }),
    review("d1", "d", "Account header (4)", 4),
    session("l", "Session list layout", 60),
    session("m", "Dock icon states", 25),
    review("m1", "m", "Dock icon states", 20),
    session("s", "Docs screenshots", 12, { cwd: "/Users/me/work/shop-docs" }),
    review("s1", "s", "Docs screenshots", 2, { cwd: "/Users/me/work/shop-docs" }),
  ];
  const hello = plain.said?.["1"]?.[0] as object;
  const card = { id: "q", kind: "approval", tool: "Bash", input: { command: "npm test" }, since: now - 150_000 };
  const said = (id: string) => ({
    ...{ ...hello, threadId: id, usage, busy: id === "d1" },
    cards: ["c1", "s1"].includes(id) ? [card] : [],
  });
  const pane = (id: string, tabs: [string, ...string[]]) => ({ kind: "pane" as const, id, tabs, active: tabs[0] });
  const beside = { kind: "split" as const, id: "s0", dir: "row" as const, ratio: 0.5 };
  return {
    ...plain,
    sessions: sessions as unknown as BridgeData["sessions"],
    waiting: [],
    said: Object.fromEntries(sessions.map(({ id }) => [id, [said(id)]])),
    workspaces: [
      { id: "w1", root: pane("p1", ["a", "a1", "b", "b1", "c", "c1", "d", "d1"]), focus: "a" },
      { id: "w2", root: { ...beside, a: pane("p2", ["l"]), b: pane("p3", ["m", "m1"]) }, focus: "l" },
      { id: "w3", root: pane("p4", ["s", "s1"]), focus: "s" },
    ],
  };
}

async function open(mode: "mocha" | "latte", rail = false, data = sidebarData()): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    // The boards are drawn on a Mac.
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, data);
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
    expect(list).toBeGreaterThanOrEqual(board === "SM-rail" ? 476 : 511);
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-sidebar')")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(page, name, drawn, build, resolve(out, `${name}.png`), 400, 800);
    await page.close();
  });
});

describe.each(["mocha", "latte"] as const)("a coordinator's fold beside its boards, in %s", (mode) => {
  it.each(["CO-folded", "CO-unfolded"] as const)("looks as %s", async (board) => {
    const page = await open(mode);
    const fold = page.getByRole("button", { name: "Fold its sessions" });
    const show = page.getByRole("button", { name: "Show its sessions" });
    const first = page.locator(".kd-sidebar").getByRole("button", { name: /^Money two decimals/ });
    await fold.click();
    await first.waitFor({ state: "hidden" });
    // It is kept: another start of the window has it folded still.
    await page.reload();
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await show.waitFor();
    expect(await first.count()).toBe(0);
    if (board === "CO-unfolded") {
      await show.click();
      await first.waitFor();
    }
    await page.locator('.kd-session[aria-current="true"]').waitFor();
    // Off the arrow, which is brighter under the pointer.
    await page.mouse.move(900, 400);
    const name = `${board}-${mode}`;
    const clip = { x: 0, y: 0, width: 400, height: 800 };
    const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-sidebar')")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(page, name, drawn, build, resolve(out, `${name}.png`), 400, 800);
    await page.close();
  });
});

describe.each(["mocha", "latte"] as const)("a newer build beside its boards, in %s", (mode) => {
  it.each(["NB-about", "NB-rail"] as const)("looks as %s", async (board) => {
    const at = new Date();
    const newerBuild = {
      tag: "v0.1.4",
      builtAt: new Date(at.getFullYear(), at.getMonth(), at.getDate(), 11, 20).getTime(),
      // Three days before, so its words are a weekday's.
      yoursAt: new Date(at.getFullYear(), at.getMonth(), at.getDate() - 3, 9).getTime(),
      changes: 12,
      newest: ["Show the running app beside the chat", "Move a workspace up or down", "Say what fills the context"],
      url: "https://github.com/snuffish-labs/moonvane/releases",
    };
    const page = await open(mode, board === "NB-rail", { ...sidebarData(), newerBuild });
    await page.getByRole("button", { name: /^Newer build/ }).click();
    await page.getByText("and 9 more changes").waitFor();
    const name = `${board}-${mode}`;
    const clip = { x: 0, y: 0, width: 400, height: 800 };
    const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-newer, .kd-newer-about')")) as axe.AxeResults;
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
  await page.keyboard.press("Meta+h");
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

/** Five workspaces, the third with two sessions, for the boards WO-move and WO-join. */
function orderData(): BridgeData {
  const now = Date.now();
  const session = (id: string, title: string, folder: string, minutes: number) => ({
    ...{ id, title, cwd: `/Users/me/work/${folder}`, state: "running" as const },
    ...{ startedAt: now - 9_000_000, activeAt: now - minutes * 60_000 },
  });
  const sessions = [
    session("1", "Order email shows the wrong total", "shop-web", 1),
    session("2", "Retry failed card payments", "shop-api", 12),
    session("3", "Search by article number", "shop-web", 26),
    session("6", "Index the articles", "shop-api", 30),
    session("4", "Faster product images", "shop-web", 48),
    session("5", "Move the logs to one place", "infra", 65),
  ];
  const hello = (cwd: string) => ({
    ...{ type: "hello", context: { cwd, forkOf: null, sessionId: null }, auth: "subscription", threadId: "t" },
    ...{ messages: [], cards: [], openScreens: [], busy: false, handover: null, stopped: false },
  });
  const row = (id: string, tabs = [id]) => ({
    ...{ id: `w${id}`, focus: id },
    root: { kind: "pane" as const, id: `p${id}`, tabs, active: id },
  });
  const said = Object.fromEntries(sessions.map((s) => [s.id, [hello(s.cwd)]]));
  const workspaces = [row("1"), row("2"), row("3", ["3", "6"]), row("4"), row("5")];
  const moved = [row("2"), row("3", ["3", "6"]), row("1"), row("4"), row("5")];
  return { past: [], sessions, said, waiting: [], inbox: { state: "signed-out" }, diffs: [], workspaces, moved };
}

describe.each(["mocha", "latte"] as const)("dragging a workspace, in %s", (mode) => {
  const names = (page: Page) =>
    page.locator(".kd-sidebar-list > *").evaluateAll((els) => els.map((e) => e.getAttribute("data-row")).join(" "));
  const middle = async (page: Page, row: string) => {
    const box = await page.locator(`[data-row="${row}"]`).boundingBox();
    if (!box) throw new Error(`No row ${row}`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, height: box.height };
  };
  const start = async (shown: string) => {
    const page = await open(mode, false, orderData());
    await page.keyboard.press(`Meta+${shown}`);
    await page.locator(`[data-row="w${shown}"] [aria-current="true"]`).waitFor();
    return page;
  };
  /** Drags on to a point. A held pointer sends no dragover here, as it does on a real screen, so it moves a little there. */
  const over = async (page: Page, x: number, y: number) => {
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.move(x + 1, y);
    await page.mouse.move(x, y);
  };
  /** The build beside board `name`, and what axe finds serious in it. */
  const compare = async (page: Page, board: string, width: number) => {
    const name = `${board}-${mode}`;
    const build = await page.screenshot({
      path: resolve(out, "build", `${name}.png`),
      clip: { x: 0, y: 0, width, height: 800 },
    });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-window')")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const other = await browser.newPage();
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(other, name, drawn, build, resolve(out, `${name}.png`), width, 800);
    await other.close();
  };

  it("makes room between two rows and puts it there, as WO-move", async () => {
    const page = await start("1");
    const from = await middle(page, "w1");
    const to = await middle(page, "w3");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await over(page, to.x, to.y + 10);
    await page.locator('[data-row="w1"][data-dragged="gap"]').waitFor();
    expect(await names(page)).toBe("w2 w3 w1 w4 w5");
    await compare(page, "WO-move", 340);
    await page.mouse.up();
    await page.locator("[data-dragged]").waitFor({ state: "detached" });
    expect(await names(page)).toBe("w2 w3 w1 w4 w5");
    const moves = () => page.evaluate(() => (window as unknown as { moves: unknown[] }).moves);
    expect(await moves()).toEqual([["w2", "w3", "w1", "w4", "w5"]]);
    // A row with two sessions goes as one, to the top. Esc in the middle of it leaves all as it was.
    for (const end of ["Escape", "drop"]) {
      const group = await middle(page, "w3");
      const top = await middle(page, "w2");
      await page.mouse.move(group.x, group.y);
      await page.mouse.down();
      await over(page, top.x, top.y - 10);
      await expect.poll(() => names(page)).toBe("w3 w2 w1 w4 w5");
      if (end === "Escape") {
        await page.keyboard.press("Escape");
        await page.locator("[data-dragged]").waitFor({ state: "detached" });
        expect(await names(page)).toBe("w2 w3 w1 w4 w5");
      }
      await page.mouse.up();
    }
    await expect.poll(moves).toHaveLength(2);
    expect((await moves())[1]).toEqual(["w3", "w2", "w1", "w4", "w5"]);
    await page.close();
  });

  it("moves a row with its keys, which keeps the focus, and with its menu, as WO-menu", async () => {
    const data = orderData();
    const { workspaces: rows = [] } = data;
    const inOrder = (...ids: string[]) => ids.flatMap((id) => rows.find((r) => r.id === id) ?? []);
    const page = await open(mode, false, { ...data, moved: inOrder("w1", "w2", "w4", "w3", "w5") });
    await page.keyboard.press("Meta+4");
    const row = page.locator('[data-row="w4"] .kd-session');
    await row.focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => names(page)).toBe("w1 w2 w4 w3 w5");
    expect(await row.evaluate((el) => el === document.activeElement)).toBe(true);
    // A group's row has the keys too, and takes all of its sessions along.
    await page.locator('[data-row="w3"] .kd-workspace-main').focus();
    await page.keyboard.press("Alt+Shift+ArrowUp");
    await page.keyboard.press("Alt+ArrowUp");
    const moves = () => page.evaluate(() => (window as unknown as { moves: unknown[] }).moves);
    await expect.poll(moves).toEqual([
      ["w1", "w2", "w4", "w3", "w5"],
      ["w1", "w2", "w3", "w4", "w5"],
    ]);
    await page.locator('[data-row="w4"]').click({ button: "right", position: { x: 120, y: 20 } });
    await page.getByRole("menuitem", { name: "Move up" }).hover();
    await compare(page, "WO-menu", 560);
    await page.getByRole("menuitem", { name: "Move down" }).click();
    await expect.poll(moves).toHaveLength(3);
    expect((await moves())[2]).toEqual(["w1", "w2", "w3", "w5", "w4"]);
    await page.close();
  });

  it("puts a session on the open one, as WO-join", async () => {
    const page = await start("4");
    const from = await middle(page, "w1");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 20, { steps: 4 });
    await page.mouse.move(700, 310, { steps: 8 });
    await page.getByText("Add as a tab").waitFor();
    await page.locator('[data-row="w1"][data-dragged="away"]').waitFor();
    expect(await names(page)).toBe("w1 w2 w3 w4 w5");
    await compare(page, "WO-join", 690);
    await page.mouse.up();
    const moves = await page.evaluate(() => (window as unknown as { moves: unknown[] }).moves);
    expect(moves).toEqual([["1", { pane: "p4", zone: "centre" }]]);
    await page.close();
  });
});

describe.each(["mocha", "latte"] as const)("a tree of sessions beside its board, in %s", (mode) => {
  it("looks as SU-tree", async () => {
    const page = await open(mode, false, treeData());
    const docs = page.locator('[data-row="w3"]');
    await docs.getByRole("button", { name: "Fold its sessions" }).click();
    await docs.getByRole("button", { name: "Show its sessions" }).waitFor();
    await page.mouse.move(900, 400);
    const name = `SU-tree-${mode}`;
    const build = await page.screenshot({
      path: resolve(out, "build", `${name}.png`),
      clip: { x: 0, y: 0, width: 400, height: 800 },
    });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-sidebar')")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(page, name, drawn, build, resolve(out, `${name}.png`), 400, 800);
    await page.close();
  });
});

describe.each(["mocha", "latte"] as const)("Clear sessions beside its boards, in %s", (mode) => {
  const archived = (page: Page) => page.evaluate(() => (window as unknown as { archived: string[] }).archived);

  /** The build beside board `name`, and what axe finds in the part that is new. */
  const compare = async (page: Page, board: string, width: number, part: string) => {
    const name = `${board}-${mode}`;
    const clip = { x: 0, y: 0, width, height: 800 };
    const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate(`axe.run('${part}')`)) as axe.AxeResults;
    expect(results.violations.map((v) => v.id)).toEqual([]);
    const other = await browser.newPage();
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(other, name, drawn, build, resolve(out, `${name}.png`), width, 800);
    await other.close();
  };

  it("looks as SU-clear-menu and SU-clear, and archives what is ticked", async () => {
    const page = await open(mode, false, doneWith());
    await page.getByRole("button", { name: "List view" }).click();
    const item = page.getByRole("menuitem", { name: /^Clear sessions…/ });
    await item.hover();
    await compare(page, "SU-clear-menu", 560, '[role="menu"]');
    await item.click();
    await page.getByRole("checkbox", { name: /^Finished/ }).waitFor();
    // The strip's own scrim is for a session that starts: over the dialog's it would be darker than the rest.
    const strip = page.locator(".kd-plan-strip");
    expect(await strip.evaluate((el) => getComputedStyle(el, "::after").content)).toBe("none");
    await compare(page, "SU-clear", 1280, ".kd-clear");
    await page.keyboard.press("Enter");
    await expect.poll(() => archived(page)).toEqual(["5", "2", "3"]);
    await page.getByText(/^Archived 3 sessions/).waitFor();
    await page.close();
  });

  it("has only what stands under the row it was opened from, and nothing you half wrote in", async () => {
    const page = await open(mode, false, doneWith());
    const row = page.locator('[data-row="w1"] .kd-session').first();
    await row.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Clear sessions…" }).click();
    const lines = page.locator(".kd-clear-name");
    await lines.first().waitFor();
    expect(await lines.allTextContents()).toEqual(["team-review Refund emails"]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^3 idle/ }).click();
    await page.locator('[data-row="w5"] .kd-session').click();
    await page
      .getByRole("textbox", { name: /message/i })
      .last()
      .fill("Also the");
    await page.getByRole("button", { name: "List view" }).click();
    await page.getByRole("menuitem", { name: /^Clear sessions…/ }).click();
    await lines.first().waitFor();
    expect(await lines.allTextContents()).toEqual(["team-review Refund emails", "Webhook retries", "Label printer"]);
    await page.close();
  });
});

describe("a tree of sessions where there is little room", () => {
  const lefts = (page: Page) =>
    page
      .locator('[data-row="w1"] [data-depth] .kd-session-name')
      .evaluateAll((names) => names.slice(0, 5).map((name) => Math.round(name.getBoundingClientRect().left)));

  it("cuts a long status short of the name", async () => {
    const page = await open("mocha", false, treeData());
    const row = page.locator('[data-row="w1"] .kd-workspace-thin').nth(1);
    await row.locator(".kd-session-end").evaluate((end) => {
      end.textContent = "Run the full integration test suite and watch for failures";
    });
    const name = await row.locator(".kd-session-name").boundingBox();
    const end = await row.locator(".kd-session-end").boundingBox();
    expect(name?.width).toBeGreaterThan(60);
    expect((end?.x ?? 0) + (end?.width ?? 0)).toBeLessThan(240);
    await page.close();
  });

  it("keeps its steps under the heading of a branch", async () => {
    const data = treeData();
    const at = { repository: { id: "github.com/shop/web", name: "shop-web" }, workBranch: "main" };
    const sessions = data.sessions.map((s) => (s.cwd.endsWith("web") ? { ...s, ...at } : s));
    // One that needs you would stand over the headings.
    const said = { ...data.said, c1: data.said?.b ?? [] };
    const page = await open("mocha", false, { ...data, sessions, said });
    const plain = await lefts(page);
    await page.evaluate(() => localStorage.setItem("moonvane.workspaceGrouping", "project"));
    await page.reload();
    await page.locator('.kd-headed[data-kind="branch"] .kd-workspace-thin').first().waitFor();
    // The branch's rows stand in by a ring and its gap.
    expect(await lefts(page)).toEqual(plain.map((left) => left + 22));
    await page.screenshot({
      path: resolve(out, "build", "SU-tree-branch.png"),
      clip: { x: 0, y: 0, width: 400, height: 800 },
    });
    await page.close();
  });

  it("slides out a split's own sessions on the rail", async () => {
    const page = await open("mocha", true, treeData());
    await page.locator('[data-row="w2"] .kd-workspace-main').hover();
    const out = page.locator('[data-row="w2"] .kd-workspace-member');
    await out.first().waitFor();
    expect(await out.locator(".kd-session-name").allTextContents()).toEqual([
      "Session list layout",
      "Dock icon states",
    ]);
    await page.close();
  });
});
