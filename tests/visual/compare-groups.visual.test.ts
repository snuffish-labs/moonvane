import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import type { Browser, Locator, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { launch } from "./pages.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** The part of `npm run compare` for your own groups, beside the GP boards, which are the left of the window. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4437, strictPort: false },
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

const now = Date.now();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const code = (f: string) => `/Users/me/code/${f}`;
const feature = { name: "feature/4211_date-filter", pushed: true };
const three = { files: 3, commits: 0 };
type More = Record<string, unknown>;
/** A session in `folder`, a clone of the repository of that name unless `more` says which. */
const s = (
  id: string,
  title: string,
  folder: string,
  ago: number,
  more: More & { branch?: { name: string; pushed: boolean } } = {},
) => ({
  ...{ id, title, cwd: code(folder), state: "running" as const, startedAt: now - 9 * DAY, activeAt: now - ago },
  repository: { id: code(folder), name: folder },
  ...(more.branch && more.branch.name !== "main" && { workBranch: more.branch.name }),
  ...more,
});
const tree = (repo: string) => ({
  worktreeOf: { checkout: code(repo), folder: code(repo) },
  repository: { id: code(repo), name: repo },
});
const led = { startedBy: "co", ...tree("shop-web") };
const sessions = [
  s("a1", "4211 · show the end date", "shop-api", 62 * MIN, { branch: feature, workLeft: three }),
  s("b", "Rate limit exports", "shop-api", 50 * MIN, {
    branch: { name: "main", pushed: true },
    workLeft: { files: 2, commits: 0 },
  }),
  s("n", "Plan the launch", "notes", 70 * MIN),
  s("a3", "4211 · try odd time zones", "shop-api", 28 * MIN, { branch: feature, workLeft: three }),
  s("a4", "4211 · list the pull requests", "shop-api", 2 * MIN, { branch: feature, workLeft: three }),
  s("q", "Refund rules", "payments", 4 * MIN),
  s("co", "Coordinator · shop-web", "shop-web", 9 * MIN, {
    coordinator: { mode: null, model: null },
    link: "5e0a94b1",
  }),
  s("m1", "Slug helper", "shop-web", 12 * MIN, { ...led, branch: { name: "lanes/slug", pushed: true }, done: true }),
  s("m2", "Report export", "shop-web", 3 * MIN, { ...led, branch: { name: "lanes/export", pushed: false } }),
  s("r", "Receipt emails twice", "wt/receipts", 6 * MIN, {
    ...{
      ...tree("shop-api"),
      branch: { name: "moonvane/receipts", pushed: false },
      workLeft: { files: 0, commits: 2 },
    },
  }),
  s("p", "Release 2.4 checklist", "shop-web", 3 * 60 * MIN, { branch: { name: "main", pushed: true } }),
  s("i1", "Try the new SDK", "shop-api", 2 * DAY),
  s("i2", "Read the invoice spec", "notes", 3 * DAY),
  s("i3", "Bump the linter", "shop-web", 4 * DAY),
  s("i4", "Name the release", "notes", 6 * DAY),
  s("c", "Cart total rounding", "shop-web", 5 * 60 * MIN, { branch: { name: "main", pushed: true } }),
];
const card = {
  ...{ id: "c1", kind: "question" as const },
  questions: [{ question: "Refund to the card?", header: "Refund", multiSelect: false, options: [] }],
};
const WORKING = ["a4", "r", "m2"];
const hello = (id: string, cwd: string, title: string) => ({
  ...{ type: "hello", auth: "subscription", threadId: id, context: { cwd, forkOf: null, sessionId: null } },
  messages: [
    { id: `u${id}`, role: "user", parts: [{ type: "text", content: title }] },
    { id: `a${id}`, role: "assistant", parts: [{ type: "text", content: "Done." }] },
  ],
  ...{ cards: id === "q" ? [card] : [], openScreens: [], busy: WORKING.includes(id) },
});
const row = (id: string, tabs = [id], more: More = {}) => ({
  ...{ id: `w-${id}`, focus: id, root: { kind: "pane" as const, id: `p-${id}`, tabs, active: id } },
  ...more,
});
const release = { group: "g1" };
const data = {
  ...{ past: [], sessions, inbox: { state: "signed-out" }, diffs: [] },
  waiting: [{ sessionId: "q", card, since: now - 4 * MIN }],
  said: Object.fromEntries(sessions.map((x) => [x.id, [hello(x.id, x.cwd, x.title)]])),
  workspaces: [
    ...[
      row("a1"),
      row("r", ["r"], release),
      row("b", ["b"], release),
      row("a3"),
      row("a4"),
      row("q"),
      row("co", ["co", "m1", "m2"]),
    ],
    ...[row("p", ["p"], { pinned: 1 }), row("c", ["c"], release), row("n"), row("i1"), row("i2"), row("i3"), row("i4")],
  ],
  groups: [
    { id: "g1", name: "Before release" },
    { id: "g2", name: "Someday" },
  ],
} as unknown as BridgeData;

const BOARDS = ["GP-list", "GP-menu", "GP-rail"] as const;
const MODES = ["mocha", "latte"] as const;
const HEIGHT = 1090;

async function open(mode: "mocha" | "latte", rail = false): Promise<Page> {
  const page = await browser.newPage({
    ...{ viewport: { width: 1280, height: HEIGHT }, deviceScaleFactor: 2, reducedMotion: "reduce" },
    colorScheme: mode === "mocha" ? "dark" : "light",
    // The boards are drawn on a Mac.
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, data);
  await page.addInitScript((rail) => {
    localStorage.setItem("moonvane.size.sidebar", "320");
    localStorage.setItem("moonvane.workspaceGrouping", "project");
    localStorage.setItem("moonvane.workspacesFolded", JSON.stringify(["/Users/me/code/shop-web"]));
    if (rail) localStorage.setItem("moonvane.sidebar.rail", "true");
  }, rail);
  await page.goto(url);
  await windowReady(page);
  return page;
}

it.each(MODES.flatMap((mode) => BOARDS.map((board) => [board, mode] as const)))(
  "looks as %s in %s",
  async (board, mode) => {
    const page = await open(mode, board === "GP-rail");
    await page.locator('[data-row="w-a3"] .kd-session').click();
    await page.mouse.move(1270, 5);
    if (board === "GP-menu") {
      await page.locator('[data-row="w-a1"] .kd-session').click({ button: "right" });
      await page.getByRole("menuitem", { name: "Move to group" }).click();
      await page.getByRole("menuitem", { name: "New group…" }).waitFor();
    }
    const name = `${board}-${mode}`;
    const width = board === "GP-menu" ? 720 : 400;
    const clip = { x: 0, y: 0, width, height: HEIGHT };
    const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-sidebar')")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(page, name, drawn, build, resolve(out, `${name}.png`), width, HEIGHT);
    await page.close();
  },
);

it("takes a workspace into a group and out of it with a real drag, though its row is drawn anew there", async () => {
  const page = await open("mocha");
  const under = (group: string) =>
    page
      .getByRole("region", { name: group })
      .locator(".kd-session-name")
      .evaluateAll((els) => els.map((e) => e.textContent?.split(" ")[0]).join(" "));
  const drag = async (from: Locator, to: Locator) => {
    const [a, b] = [await from.boundingBox(), await to.boundingBox()];
    if (!a || !b) throw new Error("Not drawn");
    await page.mouse.move(a.x + 60, a.y + 12);
    await page.mouse.down();
    // A held pointer sends no dragover here, as it does on a real screen, so it moves a little there.
    await page.mouse.move(b.x + 60, b.y + 12, { steps: 8 });
    await page.mouse.move(b.x + 61, b.y + 12);
    await page.mouse.move(b.x + 60, b.y + 12);
  };
  const row = (id: string) => page.locator(`[data-row="${id}"]`);
  await drag(row("w-n"), row("g2"));
  await expect.poll(() => under("Someday")).toBe("Plan");
  await page.mouse.up();
  await expect.poll(() => under("Someday")).toBe("Plan");
  await page.mouse.move(700, 500);
  await page.locator("[data-dragged]").waitFor({ state: "detached" });
  await drag(row("w-r"), row("/Users/me/code/shop-api"));
  await expect.poll(() => under("shop-api")).toContain("Receipt");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.mouse.move(700, 500);
  await page.locator("[data-dragged]").waitFor({ state: "detached" });
  expect(await under("Before release")).toBe("Receipt Rate Cart");
  await drag(row("w-r"), row("/Users/me/code/shop-api"));
  await page.mouse.up();
  await expect.poll(() => under("Before release")).toBe("Rate Cart");
  const moves = () => page.evaluate(() => (window as unknown as { moves: unknown[] }).moves);
  expect((await moves()).filter((m) => (m as unknown[])[0] === "group")).toEqual([
    ["group", "n", "g2"],
    ["group", "r", null],
  ]);
  await page.close();
});

it("makes a group from a workspace's menu, and takes its name at once", async () => {
  const page = await open("mocha");
  await page.locator('[data-row="w-n"] .kd-session').click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to group" }).click();
  await page.getByRole("menuitem", { name: "New group…" }).click();
  const field = page.getByRole("textbox", { name: "Name of the group" });
  await field.waitFor();
  // The menu gives the focus back as it closes, which mustn't take the field away.
  await page.waitForTimeout(400);
  expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
  await page.keyboard.type("Waiting for others");
  expect(
    await page.locator(".kd-sidebar-list").evaluate((el) => [el.scrollLeft, el.scrollWidth - el.clientWidth]),
  ).toEqual([0, 0]);
  await page.screenshot({
    path: resolve(out, "build", "GP-name-mocha.png"),
    clip: { x: 0, y: 0, width: 400, height: HEIGHT },
  });
  await page.keyboard.press("Enter");
  // The press that ends the name leaves the group open, with the workspace in it.
  await page.getByRole("region", { name: "Waiting for others" }).locator(".kd-session").waitFor();
  expect(await page.evaluate(() => document.activeElement?.className)).toBe("kd-headed-head");
  await page.close();
});
