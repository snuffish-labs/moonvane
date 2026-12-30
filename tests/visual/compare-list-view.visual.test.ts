import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** The grouped workspaces' part of `npm run compare`, beside the WV boards, which are the left of the window. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4436, strictPort: false },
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
/** All of them, or those with no branch to name. */
const dataOf = (ids: (id: string) => boolean) =>
  ({
    ...{ past: [], sessions: sessions.filter((x) => ids(x.id)), inbox: { state: "signed-out" }, diffs: [] },
    waiting: [{ sessionId: "q", card, since: now - 4 * MIN }],
    said: Object.fromEntries(sessions.map((x) => [x.id, [hello(x.id, x.cwd, x.title)]])),
    workspaces: [
      ...[row("a1"), row("r"), row("b"), row("a3"), row("a4"), row("q"), row("co", ["co", "m1", "m2"])],
      ...[row("p", ["p"], { pinned: 1 }), row("c"), row("n"), row("i1"), row("i2"), row("i3"), row("i4")],
    ].filter((w) => ids(w.focus)),
  }) as unknown as BridgeData;

const NO_BRANCH = ["p", "q", "b", "co", "m1", "m2", "c", "n", "i1", "i2", "i3", "i4"];
const BOARDS = ["WV-list", "WV-no-branch", "WV-menu", "WV-place", "WV-filter", "WV-rail"] as const;
const MODES = ["mocha", "latte"] as const;

async function open(
  mode: "mocha" | "latte",
  { plain = false, rail = false, folded = true, place = false },
): Promise<Page> {
  const page = await browser.newPage({
    ...{ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" },
    colorScheme: mode === "mocha" ? "dark" : "light",
    // The boards are drawn on a Mac.
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(
    installBridge,
    dataOf((id) => !plain || NO_BRANCH.includes(id)),
  );
  await page.addInitScript(
    ([rail, folded, place]) => {
      localStorage.setItem("moonvane.size.sidebar", "320");
      localStorage.setItem("moonvane.workspaceGrouping", "project");
      localStorage.setItem("moonvane.workspacesFolded", JSON.stringify(folded ? ["/Users/me/code/shop-web"] : []));
      const shopApi = { id: "/Users/me/code/shop-api", name: "shop-api" };
      if (place) localStorage.setItem("moonvane.place", JSON.stringify({ place: shopApi, repository: null }));
      if (rail) localStorage.setItem("moonvane.sidebar.rail", "true");
    },
    [rail, folded, place],
  );
  await page.goto(url);
  await windowReady(page);
  return page;
}

it.each(MODES.flatMap((mode) => BOARDS.map((board) => [board, mode] as const)))(
  "looks as %s in %s",
  async (board, mode) => {
    const plain = board === "WV-no-branch";
    const only = board === "WV-filter";
    const place = board === "WV-place";
    const page = await open(mode, { plain, rail: board === "WV-rail", folded: !plain && !only && !place, place });
    // The one you have open is listed too, so it is one that works where only those are.
    await page.locator(`[data-row="${plain ? "w-c" : only ? "w-a4" : "w-a3"}"] .kd-session`).click();
    await page.mouse.move(1270, 5);
    if (board === "WV-menu") {
      await page.getByRole("button", { name: "List view" }).click();
      await page.getByRole("menuitemradio", { name: "Project" }).waitFor();
    }
    if (only) {
      await page.getByRole("button", { name: "List view" }).click();
      await page.getByRole("menuitemradio", { name: /^Working/ }).click();
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "Only working" }).waitFor();
      await page.mouse.move(1270, 5);
    }
    const name = `${board}-${mode}`;
    const width = board === "WV-menu" ? 560 : 400;
    const clip = { x: 0, y: 0, width, height: 900 };
    const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run('.kd-sidebar')")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    const drawn = readFileSync(resolve(boards, `${name}.png`));
    await sideBySide(page, name, drawn, build, resolve(out, `${name}.png`), width, 900);
    await page.close();
  },
);

it("moves a project by its heading, and a session among those on its branch, with a real drag", async () => {
  const page = await open("mocha", {});
  const at = (row: string) => page.locator(`[data-row="${row}"]`);
  const names = () =>
    page
      .locator(".kd-sidebar-list :is(.kd-headed-name, .kd-session-name)")
      .evaluateAll((els) => els.map((e) => e.textContent?.replace("4211 · ", "").split(" ")[0]).join(" "));
  const drag = async (from: Locator, to: Locator, y: number) => {
    const [a, b] = [await from.boundingBox(), await to.boundingBox()];
    if (!a || !b) throw new Error("Not drawn");
    await page.mouse.move(a.x + 60, a.y + 12);
    await page.mouse.down();
    // A held pointer sends no dragover here, as it does on a real screen, so it moves a little there.
    await page.mouse.move(b.x + 60, b.y + y, { steps: 8 });
    await page.mouse.move(b.x + 61, b.y + y);
    await page.mouse.move(b.x + 60, b.y + y);
  };
  expect(await names()).toBe(
    "Release Refund shop-api feature/4211_date-filter show try list Receipt Rate shop-web notes Plan 4",
  );
  await drag(at("/Users/me/code/notes"), at("/Users/me/code/shop-api"), 4);
  await expect.poll(names).toMatch(/^Release Refund notes Plan shop-api /);
  await page.keyboard.press("Escape");
  await page.locator("[data-dragged]").waitFor({ state: "detached" });
  await page.mouse.up();
  expect(await names()).toMatch(/shop-web notes Plan 4$/);
  await drag(at("w-a4"), at("w-a1"), 4);
  await expect.poll(names).toContain("feature/4211_date-filter list show try Receipt");
  await page.mouse.up();
  await page.locator("[data-dragged]").waitFor({ state: "detached" });
  const moves = () => page.evaluate(() => (window as unknown as { moves: unknown[] }).moves);
  expect(await moves()).toEqual([["w-a4", "w-a1", "w-a3"]]);
  await page.close();
});

it("names the same number for a session in the command menu as in the list, past a folded project", async () => {
  const page = await open("mocha", {});
  const keyOf = (within: string) =>
    page.locator(within, { hasText: "Plan the launch" }).locator(".kd-kbd").first().textContent();
  const inList = await keyOf(".kd-sidebar-list .kd-session");
  await page.keyboard.press("Meta+k");
  await page.getByRole("combobox").fill("Plan the");
  await page
    .getByRole("option", { name: /Plan the launch/ })
    .first()
    .waitFor();
  expect(inList).toBe("⌘8");
  expect(await keyOf('[role="option"]')).toBe(inList);
  await page.close();
});
