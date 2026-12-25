import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Locator } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge, windowReady, withEntries } from "./bridge.js";
import { fullSprint, myWork, RECEIPT } from "./devops-data.js";
import { ITEMS } from "./item-data.js";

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
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const now = Date.now();
const data: BridgeData = {
  ...{ past: [], decisions: "[]", sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  work: myWork(now),
  sprint: fullSprint(now),
  items: { 90500: { ...ITEMS["item-task"], id: 90500, description: RECEIPT } },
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

describe("the head and the keys of DevOps", () => {
  it.concurrent.each([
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
    expect(await parts.count()).toBe(7);
    expect(await head.evaluate((h) => h.scrollWidth <= h.clientWidth)).toBe(true);
    expect((await head.boundingBox())?.height).toBe(44);
    // A key that has no room goes whole, and `?` stays.
    const keys = page.locator(".kd-work-keys > span");
    const tops = await keys.evaluateAll((all) => all.map((k) => Math.round(k.getBoundingClientRect().top)));
    const shown = tops.filter((top) => top === tops[0]).length;
    expect(shown).toBeGreaterThanOrEqual(2);
    expect(await keys.count()).toBeLessThanOrEqual(5);
    expect(
      await page.locator(".kd-work-keys").evaluate((k) => k.clientHeight / (k.firstElementChild?.clientHeight ?? 1)),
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

  it.concurrent("keeps a list in a description as its author wrote it, beside the board", async () => {
    const page = await sprintAt(1440, "board");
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
