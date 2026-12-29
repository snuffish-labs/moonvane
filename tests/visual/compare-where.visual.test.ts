import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { gitHubIssues } from "../../src/renderer/example/github-issues.js";
import { CAN_GET_ONE, issuePage, MILESTONES } from "../../src/renderer/example/issue-page.js";
import { ITEMS, itemData } from "../../src/renderer/example/item-data.js";
import { gitHubRead } from "./github-data.js";
import { brokenLabels } from "./labels.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** The part of `npm run compare` for where an item is: its page and the sheets that send, beside their boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let base: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4440, strictPort: false },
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

const now = new Date(2026, 11, 28, 16, 44).getTime();
const LONG = "example-organization/a-repository-with-a-name-that-says-everything-it-holds";

/** Your issue #187, in the repository `within`. */
function issueIn(within: string): BridgeData {
  const issue = { ...issuePage(now), organization: within };
  const gitHub = gitHubRead(now);
  if (gitHub.state !== "on" || !gitHub.read) throw new Error("the example's GitHub isn't read");
  const issues = gitHub.read.issues.map((i) => (i.id === 187 ? { ...i, organization: within } : i));
  return {
    ...{ past: [], sessions: [], waiting: [], diffs: [], inbox: { state: "signed-out" } },
    ...(itemData.work && { work: itemData.work }),
    ...{ gitHub: { ...gitHub, read: { ...gitHub.read, issues } }, items: { 187: issue }, states: issue.goes },
    ...{ teammates: CAN_GET_ONE, sprints: MILESTONES },
  };
}

/** Issue #96 of yours, which nobody has touched for 47 days and Tove has too. */
function withOld(): BridgeData {
  const [row] = gitHubIssues(now);
  const { gitHub, ...data } = issueIn("example-labs/atlas");
  if (!row || gitHub?.state !== "on" || !gitHub.read) throw new Error("the example's GitHub isn't read");
  const its = { id: 96, title: "Remember the zoom level per map", type: "Task", state: "Todo", sprint: "atlas\\v2.1" };
  const changed = new Date(now - 47 * 24 * 60 * 60_000).toISOString();
  const issues = [...gitHub.read.issues, { ...row, ...its, category: "proposed" as const, changed }];
  const page = { ...issuePage(now), ...its, category: "proposed" as const, related: { parent: null, children: [] } };
  return { ...data, gitHub: { ...gitHub, read: { ...gitHub.read, issues } }, items: { 96: page } };
}

async function openOld(page: Page) {
  const row = page.locator(".kd-list").getByRole("button", { name: "Remember the zoom level per map", exact: true });
  await row.focus();
  await page.keyboard.press("l");
  await page.getByRole("button", { name: /^Take me off/ }).waitFor();
  await page.getByText("in any common format").waitFor();
}

async function show(mode: "mocha" | "latte", data: BridgeData, width = 1440): Promise<Page> {
  const page = await browser.newPage({
    ...{ viewport: { width, height: 900 }, locale: "en-GB", reducedMotion: "reduce" },
    colorScheme: mode === "mocha" ? "dark" : "light",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.clock.install({ time: now });
  await page.addInitScript(installBridge, data);
  await page.goto(base);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+d");
  return page;
}

async function openIssue(page: Page) {
  await page.getByRole("button", { name: "Paste coordinates into search" }).first().press("Enter");
  await page.locator(".kd-item-rail").waitFor({ state: "attached" });
}
async function comment(page: Page, words: string) {
  await page.keyboard.press("r");
  await page.keyboard.type(words);
  await page.keyboard.press("Meta+Enter");
}
async function move(page: Page) {
  await page
    .locator(".kd-item-head")
    .getByRole("button", { name: /^In progress/ })
    .click();
  await page.getByRole("menuitem", { name: /^In review/ }).click();
}
async function retitle(page: Page) {
  await page.getByRole("button", { name: "Edit the title" }).click();
  await page.getByRole("textbox", { name: /^The title of/ }).fill("Paste coordinates in any format into search");
  await page.keyboard.press("Meta+Enter");
}

const ATLAS = issueIn("example-labs/atlas");
type Shot = {
  board: string;
  data: BridgeData;
  width?: number;
  open: (page: Page) => Promise<void>;
  sheet?: string;
  part?: string;
};
const SHOTS: Shot[] = [
  { board: "WH-issue", data: ATLAS, open: openIssue },
  {
    ...{ board: "WH-people", data: ATLAS },
    open: async (page) => {
      await openIssue(page);
      await page.keyboard.press("a");
      await page.getByRole("menuitemcheckbox", { name: "Mira K." }).click();
    },
  },
  {
    ...{ board: "WH-people-sheet", data: ATLAS, sheet: "Change who has example-labs/atlas #187" },
    open: async (page) => {
      await openIssue(page);
      await page.keyboard.press("a");
      await page.getByRole("menuitemcheckbox", { name: "Tove N." }).click();
      await page.getByRole("menuitemcheckbox", { name: "Mira K." }).click();
      await page.keyboard.press("Enter");
    },
  },
  {
    ...{ board: "WH-milestone", data: ATLAS },
    open: async (page) => {
      await openIssue(page);
      await page.keyboard.press("l");
      await page.getByRole("menuitem", { name: "v2.5" }).waitFor();
    },
  },
  { board: "WH-untouched", data: withOld(), part: ".kd-work-old", open: openOld },
  {
    ...{ board: "WH-untouched-sheet", data: withOld(), sheet: "Take you off example-labs/atlas #96" },
    open: async (page) => {
      await openOld(page);
      await page.keyboard.press("b");
    },
  },
  {
    ...{ board: "WH-comment", data: ATLAS, sheet: "Comment on example-labs/atlas #187" },
    open: async (page) => {
      await openIssue(page);
      await comment(page, "It takes 59,33 with a comma too now.");
    },
  },
  {
    ...{ board: "WH-status", data: ATLAS, sheet: "Move example-labs/atlas #187 to In review" },
    open: async (page) => {
      await openIssue(page);
      await move(page);
    },
  },
  {
    ...{ board: "WH-title", data: ATLAS, sheet: "Edit example-labs/atlas #187's title" },
    open: async (page) => {
      await openIssue(page);
      await retitle(page);
    },
  },
  {
    ...{ board: "WH-item", data: itemData, sheet: "Comment on Payments #9012" },
    open: async (page) => {
      const row = page.locator(".kd-list").getByRole("button", { name: ITEMS.item.title, exact: true });
      await row.click({ button: "right" });
      await page.getByRole("menuitem", { name: "Open" }).click();
      await page.locator(".kd-item-rail").waitFor({ state: "attached" });
      await comment(page, "The retries stop after three tries now.");
    },
  },
  {
    ...{ board: "WH-narrow", data: issueIn(LONG), width: 900, sheet: `Move ${LONG} #187 to In review` },
    open: async (page) => {
      await openIssue(page);
      await move(page);
    },
  },
];

it.each(SHOTS.flatMap((shot) => (["mocha", "latte"] as const).map((mode) => [shot.board, mode, shot] as const)))(
  "writes %s in %s beside its board",
  async (board, mode, { data, width, open, sheet, part = ".kd-item-head" }) => {
    const page = await show(mode, data, width);
    await open(page);
    if (sheet) await page.getByRole("dialog", { name: sheet, exact: true }).waitFor();
    await page.mouse.move(0, 0);
    expect(await brokenLabels(page)).toEqual([]);
    const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate(`axe.run('${sheet ? ".kd-send" : part}')`)) as axe.AxeResults;
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
    await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`), width);
    await page.close();
  },
  60_000,
);

/** Of each part of a head or a title: whether it is cut, and whether it stands inside what holds it. */
const partsOf = (page: Page, of: string) =>
  page.locator(of).evaluate((line) => {
    const { right } = line.getBoundingClientRect();
    return [...line.children].map((part) => ({
      cut: part.scrollWidth > part.clientWidth,
      inside: part.getBoundingClientRect().right <= right + 0.5,
    }));
  });

it.each([900, 640])(
  "cuts only a long repository's name at %s px, never the status or the buttons",
  async (width) => {
    const page = await show("mocha", issueIn(LONG), width);
    await openIssue(page);
    const [cut, whole] = [
      { cut: true, inside: true },
      { cut: false, inside: true },
    ];
    expect(await partsOf(page, ".kd-item-head > .kd-item-mono")).toEqual([cut, whole]);
    expect(await page.locator(".kd-item-head > .kd-item-mono > strong").getAttribute("title")).toBe(LONG);
    const button = await page.locator(".kd-item-head > button").last().boundingBox();
    expect((button?.x ?? width) + (button?.width ?? 0)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: resolve(out, "build", `WH-head-${width}-mocha.png`) });
    await move(page);
    const title = page.getByRole("heading", { name: `Move ${LONG} #187 to In review` });
    expect(await title.getAttribute("title")).toBe(`Move ${LONG} #187 to In review`);
    expect(await partsOf(page, ".kd-send-title")).toEqual([whole, cut, whole]);
    await page.close();
  },
  60_000,
);

it("leaves a short name whole, with no room lost beside it", async () => {
  const page = await show("mocha", itemData, 900);
  const row = page.locator(".kd-list").getByRole("button", { name: ITEMS.item.title, exact: true });
  await row.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open" }).click();
  const [place, rest] = [".kd-item-head > .kd-item-mono > strong", ".kd-item-head > .kd-item-mono > span"];
  await page.locator(place).waitFor();
  const [a, b] = [await page.locator(place).boundingBox(), await page.locator(rest).boundingBox()];
  expect((b?.x ?? 0) - (a?.x ?? 0) - (a?.width ?? 0)).toBeLessThan(1);
  expect(await page.locator(place).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
  await page.close();
}, 60_000);
