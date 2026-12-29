import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { FoundWork } from "@moonvane/azure-devops/protocol";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { failedBuild, foundWork, fullSprint, fullWork, RECEIPT } from "../../src/renderer/example/devops-data.js";
import { ITEMS, readsOf } from "../../src/renderer/example/item-data.js";
import { DRAFT, discussions, THREADS } from "../../src/renderer/example/thread-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { notUnderlined } from "./underlined.js";
import { windowReady } from "./window-ready.js";

/**
 * The Sprint tab with a sprint as full as a real one: long titles, a long sprint name, and lists and code in a
 * description. Screenshots go to dist/screenshots.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4187, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(shots, "every"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const now = Date.now();
const sprint = fullSprint(now);
const found = foundWork(now);
const data: BridgeData = {
  ...{ past: [], decisions: "[]", sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  work: fullWork(now),
  discussions: discussions(THREADS.slice(0, 1)),
  drafts: { 9012: DRAFT },
  sprint,
  found,
  items: {
    ...readsOf(found.items),
    ...readsOf(sprint.sprint?.items),
    90500: { ...ITEMS["item-task"], id: 90500, description: RECEIPT },
    9012: ITEMS.item,
  },
};

/** The Sprint tab of a window this wide, as its board or its items. */
async function sprintAt(width: number, mode: "board" | "items", colorScheme: "dark" | "light" = "dark") {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    colorScheme,
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  page.setDefaultTimeout(10_000);
  await page.addInitScript(installBridge, withEntries(data));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+d");
  await page.getByRole("tab", { name: "Sprint" }).click();
  await page.getByRole("button", { name: /^Sprint: / }).waitFor();
  if (mode === "board") {
    await page.keyboard.press("b");
    await page.locator(".kd-board .kd-list-title").first().waitFor();
  }
  return page;
}

/** On how many rows they stand. */
const rowsOf = async (of: Locator) =>
  new Set(await of.evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)))).size;

describe("the head and the keys of Work", () => {
  it.concurrent.each([
    [712, "items"],
    [1000, "items"],
    [1000, "board"],
    [1440, "items"],
    [2200, "board"],
  ] as const)("stand on one row each at %i px over the sprint's %s", async (width, mode) => {
    const page = await sprintAt(width, mode);
    const head = page.locator(".kd-work-head");
    await page.screenshot({ path: resolve(shots, `full-rows-${mode}-${width}.png`) });
    // The team, every tab with the key that steps them, and the way out: none is cut or pushed out of the row.
    const parts = head.locator(":is(.kd-work-team, [role=tab], .kd-kbd, a)");
    expect(await parts.count()).toBe(8);
    expect(await head.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
    expect((await head.boundingBox())?.height).toBe(44);
    expect(await notUnderlined(head)).toEqual([]);
    // A key that has no room goes whole, and `?` stays.
    const keys = page.locator(".kd-keys-bar-hints > span");
    const tops = await keys.evaluateAll((all) => all.map((k) => Math.round(k.getBoundingClientRect().top)));
    const shown = tops.filter((top) => top === tops[0]).length;
    expect(shown).toBeGreaterThanOrEqual(2);
    expect(await keys.count()).toBeLessThanOrEqual(5);
    expect(
      await page
        .locator(".kd-keys-bar-hints")
        .evaluate((k) => k.clientHeight / (k.firstElementChild?.clientHeight ?? 1)),
    ).toBe(1);
    await page.keyboard.press("?");
    await page.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor();
    await page.keyboard.press("Escape");
    // My work has one button more in the row.
    await page.getByRole("tab", { name: /^My work/ }).click();
    await head.getByRole("button", { name: /^Stand-up/ }).waitFor();
    expect(await head.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
    await page.close();
  });
});

/** A tab of Work in a window this wide. */
async function tabAt(
  width: number,
  tab: "My work" | "Sprint" | "All items",
  colorScheme: "dark" | "light" = "dark",
  more: Partial<BridgeData> = {},
) {
  if (tab === "Sprint") return sprintAt(width, "items", colorScheme);
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    colorScheme,
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  page.setDefaultTimeout(10_000);
  await page.addInitScript(installBridge, withEntries({ ...data, ...more }));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+d");
  // Work opens on My work, with the focus on its picked row.
  if (tab !== "My work") await page.getByRole("tab", { name: tab }).click();
  await page.getByRole("tabpanel", { name: tab }).locator(".kd-list-title").first().waitFor();
  return page;
}

describe("the picked item beside its list", () => {
  it.concurrent.each([
    ["My work", "dark"],
    ["My work", "light"],
    ["Sprint", "dark"],
    ["Sprint", "light"],
    ["All items", "dark"],
    ["All items", "light"],
  ] as const)(
    "stands beside %s at 1440 px, %s, as tall as the tab while the list scrolls",
    async (tab, colorScheme) => {
      const page = await tabAt(1440, tab, colorScheme);
      const main = page.getByRole("tabpanel", { name: tab });
      const panel = main.getByRole("complementary");
      await panel.getByRole("heading", { name: "Description" }).waitFor();
      await page.screenshot({
        path: resolve(shots, `panel-${tab.toLowerCase().replace(" ", "-")}-${colorScheme}.png`),
      });
      const boxes = async () => {
        const [tabBox, panelBox] = [await main.boundingBox(), await panel.boundingBox()];
        if (!tabBox || !panelBox) throw new Error("The tab and its panel have no boxes");
        return { tab: tabBox, panel: panelBox };
      };
      const first = await boxes();
      expect(first.panel).toEqual({
        x: first.tab.x + first.tab.width - 400,
        y: first.tab.y,
        width: 400,
        height: first.tab.height,
      });
      // The page's own parts start where they do without the panel.
      const top = await main.locator(".kd-work-page > :not(.kd-item-panel)").first().boundingBox();
      expect(top && top.y - first.tab.y).toBe(tab === "My work" ? 8 : 16);
      // The list ends where the panel starts, and nothing scrolls sideways.
      const list = await main.locator(".kd-list").first().boundingBox();
      expect(list && list.x + list.width).toBeLessThanOrEqual(first.panel.x);
      expect(list?.width).toBeGreaterThanOrEqual(600);
      expect(await main.evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
      await main.evaluate((m) => m.scrollTo(0, m.scrollHeight));
      expect((await boxes()).panel).toEqual(first.panel);
      // J and K move the pick and the panel follows; Enter opens the page as before.
      const picked = await panel.getAttribute("aria-label");
      await page.keyboard.press("j");
      await expect.poll(() => panel.getAttribute("aria-label")).not.toBe(picked);
      await page.keyboard.press("k");
      await expect.poll(() => panel.getAttribute("aria-label")).toBe(picked);
      await page.keyboard.press("Enter");
      await page.getByRole("complementary", { name: "Details" }).waitFor();
      await page.close();
    },
  );

  it.concurrent("stands beside the board too, with the same width", async () => {
    const page = await sprintAt(1440, "board");
    await page.locator(".kd-board .kd-list-title").first().click();
    const panel = page.getByRole("complementary");
    await panel.getByRole("button", { name: /^Open/ }).waitFor();
    const main = await page.getByRole("tabpanel").boundingBox();
    expect(await panel.boundingBox()).toEqual(
      main && { x: main.x + main.width - 400, y: main.y, width: 400, height: main.height },
    );
    await page.close();
  });

  it.concurrent.each(["My work", "Sprint", "All items"] as const)("gives way in %s at 1000 px", async (tab) => {
    const page = await tabAt(1000, tab);
    expect(await page.getByRole("complementary").count()).toBe(0);
    await page.close();
  });

  it.concurrent("keeps its room when the picked row has no item, so no row moves", async () => {
    const page = await tabAt(1440, "Sprint");
    const row = page.getByRole("tabpanel").locator(".kd-list-title").first();
    await page.getByRole("complementary").waitFor();
    // The focus scrolls the list down to the line; sideways nothing moves.
    const across = async () => {
      const box = await row.boundingBox();
      return box && [box.x, box.width];
    };
    const before = await across();
    await page.getByRole("button", { name: /^\d+ done/ }).focus();
    await page.getByText("What is done shows when you open this line.").waitFor();
    expect(await page.getByRole("complementary").count()).toBe(0);
    expect(await across()).toEqual(before);
    await page.close();
  });

  it.concurrent("gives way when a wider sidebar leaves the list too little room", async () => {
    const page = await tabAt(1280, "All items");
    await page.getByRole("complementary").waitFor();
    const edge = page.getByRole("separator", { name: /^Resize sidebar/ });
    await edge.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => page.getByRole("complementary").count()).toBe(0);
    await page.close();
  });

  it.concurrent("is wider in the widest window", async () => {
    const page = await tabAt(2200, "Sprint");
    const panel = page.getByRole("complementary");
    await panel.getByRole("heading", { name: "Description" }).waitFor();
    expect((await panel.boundingBox())?.width).toBe(480);
    await page.screenshot({ path: resolve(shots, "panel-sprint-2200.png") });
    await page.close();
  });
});

describe("a full sprint", () => {
  it.concurrent.each([
    [1000, "dark"],
    [1440, "dark"],
    [1440, "light"],
    [2200, "dark"],
  ] as const)("shows every word of a task's title on the board at %i px, %s", async (width, colorScheme) => {
    const page = await sprintAt(width, "board", colorScheme);
    // The names stand in tiles that scroll down, never sideways, and none runs over its card.
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".kd-board .kd-list-title")]
        .filter((t) => {
          const card = t.closest("li");
          return (
            t.scrollWidth > t.clientWidth ||
            !card ||
            t.getBoundingClientRect().right > card.getBoundingClientRect().right
          );
        })
        .map((t) => t.textContent),
    );
    await page.screenshot({ path: resolve(shots, `full-board-${width}-${colorScheme}.png`) });
    expect(cut).toEqual([]);
    await page.close();
  });

  it.concurrent("stands every column beside the others, with an empty one and what is done as strips", async () => {
    const page = await sprintAt(1440, "board");
    const board = page.locator(".kd-board");
    const tile = (name: string) => board.getByRole("region", { name, exact: true }).boundingBox();
    const [all, todo, doing, review, test, done] = await Promise.all([
      board.boundingBox(),
      ...["To do", "Doing", "In review"].map(tile),
      page.getByRole("button", { name: /^Test \d+/ }).boundingBox(),
      page.getByRole("button", { name: /^Done \d+/ }).boundingBox(),
    ]);
    for (const column of [todo, doing, review]) {
      expect(column?.width).toBeGreaterThanOrEqual(240);
      expect(column?.width).toBeCloseTo(todo?.width ?? 0, 0);
    }
    expect([test?.width, done?.width]).toEqual([44, 44]);
    for (const column of [todo, doing, review, test, done])
      expect([column?.y, column?.height]).toEqual([todo?.y, all?.height]);
    // With the panel closed they all have room.
    expect(await board.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);
    const column = board.getByRole("region", { name: "Doing" });
    // The items without tasks are one line at the foot of the column of their state.
    const line = column.getByRole("button", { name: /^21 items without tasks/ });
    expect((await line.boundingBox())?.height).toBeLessThan(40);
    // A card's last line has its number and its item's title, cut before who has it.
    const foot = page.locator(".kd-sprint-task-foot").first();
    const [of, who] = await Promise.all(
      [foot.locator(".kd-sprint-task-of"), foot.locator(".kd-sprint-person")].map((l) => l.boundingBox()),
    );
    expect(of && who && of.x + of.width).toBeLessThanOrEqual(who?.x ?? 0);
    expect((await foot.boundingBox())?.height).toBeLessThan(30);
    // J goes on from the column's last task to the line, and Enter opens it.
    await column.locator(".kd-list-title").last().focus();
    await page.keyboard.press("j");
    expect(await line.evaluate((l) => l === document.activeElement)).toBe(true);
    const tops = await column.locator(".kd-list-title").evaluateAll((ts) => ts.map((t) => t.getBoundingClientRect().y));
    await page.keyboard.press("Enter");
    const items = line.locator("xpath=following-sibling::*");
    await items.waitFor();
    // Its tasks don't move, and the items stand under the line, inside the column.
    const after = await column
      .locator(".kd-list-title")
      .evaluateAll((ts) => ts.map((t) => t.getBoundingClientRect().y));
    expect(after.slice(0, tops.length)).toEqual(tops);
    const [at, under, around] = await Promise.all([line, items, column].map((l) => l.boundingBox()));
    expect(under?.y).toBeGreaterThanOrEqual((at?.y ?? 0) + (at?.height ?? 0));
    expect(under && under.y + under.height).toBeLessThanOrEqual((around?.y ?? 0) + (around?.height ?? 0));
    expect(under?.height).toBeGreaterThan(200);
    await page.keyboard.press("j");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toMatch(/^Move the monthly payout/);
    await page.screenshot({ path: resolve(shots, "full-board-bare-1440.png") });
    await page.close();
  });

  it.concurrent("keeps the clicked task's column in sight when its panel takes the board's room", async () => {
    const page = await sprintAt(1440, "board");
    const board = page.locator(".kd-board");
    const review = board.getByRole("region", { name: "In review" });
    const far = page.getByText(/done, 5 of 10 days gone$/);
    const inHead = async () => {
      const [words, head] = await Promise.all([far, page.locator(".kd-sprint-over")].map((l) => l.boundingBox()));
      return !!words && !!head && words.y < head.y + head.height;
    };
    expect(await inHead()).toBe(true);
    await review.locator(".kd-list-title").first().click();
    await page.getByRole("complementary").waitFor();
    const [column, all] = await Promise.all([review, board].map((l) => l.boundingBox()));
    expect(column?.x).toBeGreaterThanOrEqual((all?.x ?? 0) - 1);
    expect((column?.x ?? 0) + (column?.width ?? 0)).toBeLessThanOrEqual((all?.x ?? 0) + (all?.width ?? 0) + 1);
    // The head has no room for how far the sprint is, so all of it goes.
    expect(await inHead()).toBe(false);
    await page.screenshot({ path: resolve(shots, "full-board-panel-1440.png") });
    await page.close();
  });

  it.concurrent("keeps a card's last line inside the narrowest column, with every label on it", async () => {
    const page = await sprintAt(1000, "board");
    const card = page.locator(".kd-sprint-task", { has: page.locator(".kd-sprint-still") }).first();
    const over = await card.evaluate((c) => {
      const blocked = document.createElement("span");
      blocked.className = "kd-sprint-blocked";
      blocked.textContent = "✗ Blocked";
      c.querySelector(".kd-sprint-still")?.after(blocked);
      const inside = c.getBoundingClientRect().right;
      return [...c.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > inside).length;
    });
    expect((await card.boundingBox())?.width).toBe(224);
    expect(over).toBe(0);
    await page.close();
  });

  it.concurrent("has room for every column beside the panel in the widest window", async () => {
    const page = await sprintAt(2200, "board");
    const board = page.locator(".kd-board");
    await board.locator(".kd-list-title").first().click();
    await page.getByRole("complementary").waitFor();
    expect(await board.locator("[data-column]").count()).toBe(5);
    expect(await board.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);
    await page.screenshot({ path: resolve(shots, "full-board-panel-2200.png") });
    await page.close();
  });

  it.concurrent("keeps a list in a description as its author wrote it, beside the board", async () => {
    const page = await sprintAt(1440, "board");
    await page.locator(".kd-board .kd-list-title").first().click();
    const point = page
      .getByRole("complementary", { name: "#90500" })
      .getByRole("listitem")
      .filter({ hasText: "Page:" });
    await point.waitFor();
    expect(await point.evaluate((li) => getComputedStyle(li).display)).toBe("list-item");
    await page.close();
  });

  it.concurrent.each([
    [960, "items"],
    [960, "board"],
    [1000, "items"],
    [1440, "board"],
  ] as const)("keeps the head's choices and arrows whole at %i px over its %s", async (width, mode) => {
    const page = await sprintAt(width, mode);
    await page.screenshot({ path: resolve(shots, `full-head-${mode}-${width}.png`) });
    for (const choice of await page.locator(".kd-sprint-head .kd-segmented").all())
      expect(await rowsOf(choice.locator(".kd-segment"))).toBe(1);
    // The chip of B stays beside the choice it changes.
    const [choice, chip] = await Promise.all(
      [".kd-sprint-mode", ".kd-sprint-mode + *"].map((of) => page.locator(of).boundingBox()),
    );
    expect(chip?.y).toBeLessThan((choice?.y ?? 0) + (choice?.height ?? 0));
    expect(await rowsOf(page.locator(".kd-sprint-nav > .kd-button"))).toBe(1);
    await page.close();
  });
});

describe("the sprint's list", () => {
  it.concurrent.each(["dark", "light"] as const)(
    "keeps every item on one row, with the picked item's tasks under their states in the panel, %s",
    async (colorScheme) => {
      const page = await tabAt(1440, "Sprint", colorScheme);
      const main = page.getByRole("tabpanel", { name: "Sprint" });
      // The first item that moves has tasks in every state.
      await main
        .getByRole("region", { name: /^Moving, / })
        .locator(".kd-list-title")
        .first()
        .focus();
      const panel = page.getByRole("complementary", { name: "#9040" });
      await panel.getByRole("heading", { level: 3 }).first().waitFor();
      await page.screenshot({ path: resolve(shots, `rows-sprint-${colorScheme}.png`) });
      // However many tasks an item has and however long its title is, its row is as high as one line.
      const rows = await main
        .locator(".kd-list-row")
        .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height));
      expect(rows.length).toBeGreaterThan(5);
      expect(new Set(rows)).toEqual(new Set([32]));
      // The columns are named once, and a group's name starts where the list does.
      expect(await main.getByText("Moved", { exact: true }).count()).toBe(1);
      const [list, name] = await Promise.all(
        [main.locator(".kd-list"), main.getByRole("heading", { name: /^Standing still, / })].map((l) =>
          l.boundingBox(),
        ),
      );
      expect(name && list && name.x - list.x).toBe(8);
      // In the panel a task takes the lines its title needs, under the state it is in.
      const states = await panel.getByRole("heading", { level: 3 }).allTextContents();
      expect(states.filter((state) => /^(To do|Doing|In review), \d+$/.test(state)).length).toBeGreaterThan(0);
      const task = panel.locator(".kd-item-near-title").first();
      expect(await task.evaluate((t) => t.scrollWidth <= t.clientWidth && t.getBoundingClientRect().height > 30)).toBe(
        true,
      );
      await page.close();
    },
  );

  it.concurrent("gives the people's room and the bars' to the words where the list is narrow", async () => {
    const wide = await tabAt(1440, "Sprint");
    const pace = /^\d+ of \d+ (tasks|items) done, with \d+ of \d+ days gone\.$/;
    await wide.getByText(pace).waitFor();
    expect(await wide.getByText("People", { exact: true }).count()).toBe(1);
    await wide.close();
    // The panel takes its 400 px first, so the list is narrowest just where the panel has come.
    const page = await tabAt(1280, "Sprint");
    await page.getByRole("complementary").waitFor();
    await page.screenshot({ path: resolve(shots, "rows-sprint-1280.png") });
    expect(await page.getByText("People", { exact: true }).count()).toBe(0);
    // How far the sprint is stays whole in words, on the sentence's line or under it; the bars are cut off whole.
    const words = page.getByText(pace);
    expect(await words.evaluate((w) => w.scrollWidth <= w.clientWidth)).toBe(true);
    const [far, bars] = await Promise.all(
      [page.locator(".kd-sprint-far"), page.locator(".kd-sprint-pace")].map((l) => l.boundingBox()),
    );
    expect(bars?.y).toBeGreaterThanOrEqual((far?.y ?? 0) + (far?.height ?? 0));
    const main = page.getByRole("tabpanel", { name: "Sprint" });
    expect(await main.evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
    await page.close();
  });
});

/** How high a row is: its title, and under it where it is and how it stands (board GH-work). */
const TWO_LINES = 52;
const whole = (heights: number[]) => new Set(heights.map(Math.floor));

describe("My work's rows", () => {
  /** The heights of what `at` finds in My work. */
  const heights = (page: Page, at: string) =>
    page
      .getByRole("tabpanel", { name: "My work" })
      .locator(at)
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height));

  it.concurrent.each(["dark", "light"] as const)(
    "are two lines each beside the panel, with every group's name at the left edge of its rows, %s",
    async (colorScheme) => {
      const page = await tabAt(1440, "My work", colorScheme);
      const main = page.getByRole("tabpanel", { name: "My work" });
      await page.getByRole("complementary").waitFor();
      await page.screenshot({ path: resolve(shots, `rows-my-work-${colorScheme}.png`) });
      // However long its title is, a row is as high as one line of it and what stands under it.
      const rows = await heights(page, ".kd-list-row");
      expect(rows.length).toBeGreaterThan(5);
      expect(whole(rows)).toEqual(new Set([TWO_LINES]));
      // A group is its rows, the room around them and the rule over it.
      const group = main.getByRole("region", { name: /^Next/ });
      expect((await group.boundingBox())?.height).toBeCloseTo(2 * (rows[0] ?? 0) + 2 * 4 + 1, 0);
      // Its name starts at the list's own edge, and its row beside it.
      const [list, name, row] = await Promise.all(
        [main.locator(".kd-list"), group.getByRole("heading"), group.locator(".kd-list-row").first()].map((l) =>
          l.boundingBox(),
        ),
      );
      expect(name && list && name.x - list.x).toBe(8);
      expect(row && list && row.x - list.x).toBe(140);
      // A long title is cut, and its number still shows.
      const title = group.locator(".kd-list-title").first();
      expect(await title.evaluate((t) => t.scrollWidth > t.clientWidth)).toBe(true);
      const number = await group.getByText("#9108").boundingBox();
      expect(number && row && number.x + number.width).toBeLessThan((row?.x ?? 0) + (row?.width ?? 0));
      expect(await main.evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
      await page.close();
    },
  );

  it.concurrent.each(["dark", "light"] as const)(
    "say who asks in the waiting tone, and in the text's own on the picked row, %s",
    async (colorScheme) => {
      const page = await tabAt(1440, "My work", colorScheme);
      const needs = page.getByRole("tabpanel", { name: "My work" }).getByRole("region", { name: /^Needs you, 1/ });
      const asks = needs.getByText("Anna L. asks you");
      /** The colour of the words, and what a token is here. */
      const colours = () =>
        asks.evaluate((words) => {
          const of = (token: string) => {
            const probe = words.appendChild(document.createElement("i"));
            probe.style.color = `var(${token})`;
            const { color } = getComputedStyle(probe);
            probe.remove();
            return color;
          };
          return { words: getComputedStyle(words).color, fg: of("--fg"), waiting: of("--waiting") };
        });
      // The view opens on it, and --waiting is under AA on the picked row's surface in Latte.
      expect(await needs.getByRole("button", { name: /^Retry declined/ }).getAttribute("aria-current")).toBe("true");
      const picked = await colours();
      expect(picked.words).toBe(picked.fg);
      await page.keyboard.press("j");
      await page.mouse.move(0, 0);
      const beside = await colours();
      expect(beside.words).toBe(beside.waiting);
      expect(beside.waiting).not.toBe(beside.fg);
      await page.screenshot({ path: resolve(shots, `rows-my-work-asks-${colorScheme}.png`) });
      await page.close();
    },
  );

  it.concurrent("wrap a long title to two lines where no panel shows it whole, with its number under it", async () => {
    const page = await tabAt(1000, "My work");
    const main = page.getByRole("tabpanel", { name: "My work" });
    await page.screenshot({ path: resolve(shots, "rows-my-work-1000.png") });
    // Two lines show, and the rest is cut.
    expect(new Set(await heights(page, ".kd-list-title"))).toEqual(new Set([39]));
    const row = main.getByRole("listitem").filter({ hasText: "#9012" });
    expect(await row.locator(".kd-list-title").evaluate((t) => t.scrollHeight > t.clientHeight)).toBe(true);
    const [box, number] = [await row.boundingBox(), await row.getByText("#9012").boundingBox()];
    expect(number && box && number.y >= box.y && number.y + number.height <= box.y + box.height).toBe(true);
    expect(await main.evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
    await page.close();
  });

  it.concurrent("keep every column on the list at the narrowest window with the panel", async () => {
    // A failed build puts a chevron before each row's kind, which is the least room the columns get.
    const page = await tabAt(1280, "My work", "dark", { builds: failedBuild(now, [9052]) });
    const main = page.getByRole("tabpanel", { name: "My work" });
    const panel = await page.getByRole("complementary").boundingBox();
    const ends = await main
      .locator(".kd-list-row > :last-child, .kd-list > .kd-list-head > :last-child")
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().right));
    expect(ends.length).toBeGreaterThan(5);
    expect(Math.max(...ends)).toBeLessThanOrEqual((panel?.x ?? 0) - 16);
    expect(whole(await heights(page, ".kd-list-row"))).toEqual(new Set([TWO_LINES]));
    await page.close();
  });

  it.concurrent("show the whole branch of a build that is for none of your items, however long its repository is", async () => {
    const builds = failedBuild(now);
    if (builds.state !== "synced") throw new Error("No failed build to show");
    const page = await tabAt(1440, "My work", "dark", {
      builds: {
        ...builds,
        items: builds.items.map((b) => ({ ...b, repository: "payments-service-backend-and-workers" })),
      },
    });
    const row = page.getByRole("tabpanel", { name: "My work" }).getByRole("listitem").first();
    const branch = row.getByRole("button", { name: "feature/9052-mask-logs", exact: true });
    expect(await branch.evaluate((b) => b.scrollWidth <= b.clientWidth)).toBe(true);
    await page.screenshot({ path: resolve(shots, "rows-my-work-build.png") });
    await page.close();
  });
});

describe("all items as a table of two-line rows", () => {
  const long = (words: string) => `${words} `.repeat(6).trim();
  const rowHeights = (main: Locator) =>
    main.locator(".kd-list-row").evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height));
  const crowded: FoundWork = {
    ...found,
    items: found.items.map((item, n) =>
      n === 1
        ? {
            ...item,
            title: long("Send the receipt again when the customer asks"),
            parent: { id: 8801, title: long("Everything a shop needs to answer its customers") },
            state: "Ready for the next review",
            sprint: "shop\\The sprint before the summer release",
          }
        : item,
    ),
  };

  it.concurrent.each([
    [1000, "dark", ["Part of", "Moved"]],
    [1280, "dark", ["Moved"]],
    [1440, "light", ["Part of", "Moved"]],
    [2200, "dark", ["Part of", "Moved"]],
    [2560, "light", ["Part of", "Moved"]],
  ] as const)(
    "keeps a row two lines at %i px, %s, whatever its title, what it is part of and its sprint are",
    async (width, colorScheme, names) => {
      const page = await tabAt(width, "All items", colorScheme, { found: crowded });
      const main = page.getByRole("tabpanel", { name: "All items" });
      await page.screenshot({ path: resolve(shots, `rows-all-items-${width}-${colorScheme}.png`) });
      expect(whole(await rowHeights(main))).toEqual(new Set([TWO_LINES]));
      // A narrow list leaves out what the panel beside it says; at 1000 px there is no panel, so nothing is left out.
      const heads = await main.locator(".kd-list > .kd-list-head > span").allTextContents();
      expect(heads.filter(Boolean)).toEqual(names);
      // Nothing runs out of its row, and the long title is cut, with its number under it.
      expect(await main.evaluate((m) => m.scrollWidth <= m.clientWidth)).toBe(true);
      const row = main.getByRole("listitem").nth(1);
      const [title, number, line] = await Promise.all(
        [row.locator(".kd-list-title"), row.locator(".kd-list-number"), row.locator(".kd-list-row")].map((l) =>
          l.boundingBox(),
        ),
      );
      expect(await row.locator(".kd-list-title").evaluate((t) => t.scrollWidth > t.clientWidth)).toBe(true);
      if (!title || !number || !line) throw new Error("The row has no title, number or line");
      expect(number.y).toBeGreaterThanOrEqual(title.y + title.height);
      expect(number.x + number.width).toBeLessThanOrEqual(line.x + line.width);
      // Who has it is their picture, with the name beside it only in the widest list.
      const who = main.getByRole("listitem").first().locator(".kd-search-who > :last-child");
      const room = (await main.locator(".kd-list").boundingBox())?.width ?? 0;
      expect(((await who.boundingBox())?.width ?? 0) > 1).toBe(room >= 1500);
      expect(room >= 1500).toBe(width === 2560);
      // No cell is set over the one beside it.
      const cells = await row
        .locator(".kd-list-cell")
        .evaluateAll((all) => all.map((c) => [c.getBoundingClientRect().left, c.getBoundingClientRect().right]));
      for (const [i, cell] of cells.entries()) expect(cell[0]).toBeGreaterThanOrEqual(cells[i - 1]?.[1] ?? 0);
      await page.close();
    },
  );

  it.concurrent("marks what Find found, in the same rows", async () => {
    const page = await tabAt(1440, "All items");
    const main = page.getByRole("tabpanel", { name: "All items" });
    await page.keyboard.press("/");
    await page.keyboard.type("refund");
    await main.locator("mark").first().waitFor();
    expect(new Set(await main.locator("mark").allTextContents()).size).toBeGreaterThan(0);
    expect(whole(await rowHeights(main))).toEqual(new Set([TWO_LINES]));
    await page.screenshot({ path: resolve(shots, "rows-all-items-found.png") });
    await page.close();
  });
});

describe("every tab with full data", () => {
  /** What reaches past the right edge of the row it stands in, and each row that reaches past the view's. */
  const out = (page: Page) =>
    page.evaluate(() => {
      const view = document.querySelector(".kd-work");
      if (!view) return ["no Work view"];
      const edge = Math.min(innerWidth, Math.ceil(view.getBoundingClientRect().right));
      const rows =
        ".kd-work-head, .kd-work-foot, .kd-list-head, .kd-list-group-name, .kd-list-row, .kd-thread-row, .kd-sprint-task";
      // A heading that only a screen reader hears is clipped away, and what it says isn't laid out.
      const seen = [...view.querySelectorAll<HTMLElement>(rows)].filter((r) => getComputedStyle(r).clipPath === "none");
      return seen.flatMap((row) => {
        // The board scrolls sideways where its columns have no room, so a card only has to hold what it says.
        const own = row.getBoundingClientRect().right;
        const right = (row.closest(".kd-board") ? own : Math.min(edge, own)) + 1;
        return [row, ...row.querySelectorAll<HTMLElement>("*")]
          .filter((e) => e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().right > right)
          .map((e) => `${e.className}: ${e.textContent?.slice(0, 40)}`);
      });
    });

  it.concurrent.each(
    ([1000, 1440, 2200] as const).flatMap((width) =>
      (["dark", "light"] as const).flatMap((scheme) => [
        [width, scheme, "open"] as const,
        [width, scheme, "folded"] as const,
      ]),
    ),
  )("keeps every row inside the window at %i px, %s, the sidebar %s", async (width, colorScheme, sidebar) => {
    const page = await tabAt(width, "My work", colorScheme, { discussions: discussions(THREADS) });
    if (sidebar === "folded") {
      await page.keyboard.press("Meta+Shift+b");
      await page.locator('.kd-window[data-rail="true"]').waitFor();
    }
    const shot = async (tab: string) => {
      await page.screenshot({ path: resolve(shots, "every", `${tab}-${width}-${colorScheme}-${sidebar}.png`) });
      expect(await out(page), tab).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), tab).toBe(true);
    };
    await shot("my-work");
    await page.getByRole("tab", { name: "Sprint" }).click();
    await page.getByRole("button", { name: /^Sprint: / }).waitFor();
    await page.getByRole("tabpanel", { name: "Sprint" }).locator(".kd-list-title").first().waitFor();
    await shot("sprint");
    await page.keyboard.press("b");
    await page.locator(".kd-board .kd-list-title").first().waitFor();
    await shot("sprint-board");
    await page.getByRole("tab", { name: /^Threads/ }).click();
    await page.getByRole("tabpanel", { name: "Threads" }).locator(".kd-thread-title").first().waitFor();
    await shot("threads");
    await page.getByRole("tab", { name: "All items" }).click();
    await page.getByRole("tabpanel", { name: "All items" }).locator(".kd-list-title").first().waitFor();
    await shot("all-items");
    await page.close();
  });
});
