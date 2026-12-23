import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installBridge, windowReady } from "./bridge.js";
import { orchard, VIEWED } from "./file-tree-data.js";
import { sideBySide } from "./side-by-side.js";

/**
 * The file tree's part of `npm run compare`: the FT boards' own files in a session's review and in a pull request's,
 * the review shot at 1440×900 in Mocha and Latte beside its board. The rows are measured too, since the boards hold
 * them to one height and a step in for every folder.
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
    preview: { port: 4390, strictPort: false },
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

const FIRST = { session: "CHANGELOG.md", pull: "Clock.cs" };
const REVIEW = { session: "Review changes", pull: "Review !2104" };

/** Opens the boards' files in a review that is 1440×900 inside its window, with the boards' files viewed. */
async function open(
  kind: "session" | "pull",
  mode: "mocha" | "latte",
  { motion = false, data = orchard } = {},
): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: motion ? "no-preference" : "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, data);
  await page.goto(url);
  await windowReady(page);
  if (kind === "session") for (const key of ["Meta+1", "Meta+Shift+r"]) await page.keyboard.press(key);
  else {
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
  }
  await page.getByRole("navigation", { name: "Changed files" }).getByText("Clock.cs").waitFor();
  const box = await page.getByRole("region", { name: REVIEW[kind], exact: true }).boundingBox();
  if (!box) throw new Error("The review isn't shown");
  await page.setViewportSize({ width: 1440 + 1440 - box.width, height: 900 + 900 - box.height });
  for (const name of VIEWED)
    await page
      .getByRole("article")
      .getByRole("checkbox", { name: new RegExp(`^Viewed .*/${name}$`) })
      .click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator(".kd-review-diffs").evaluate((diffs) => diffs.scrollTo(0, 0));
  // The list goes back to its top with the diffs.
  await page.locator("li[data-here]", { hasText: data === orchard ? FIRST[kind] : FIRST.session }).waitFor();
  return page;
}

/** Shoots the review and lays it beside its board. */
async function compare(page: Page, kind: "session" | "pull", name: string, mode: "mocha" | "latte") {
  await page.mouse.move(5, 5);
  const build = await page
    .getByRole("region", { name: REVIEW[kind], exact: true })
    .screenshot({ path: resolve(out, "build", `${name}-${mode}.png`) });
  const board = readFileSync(resolve(boards, `${name}-${mode}.png`));
  await sideBySide(page, `${name}, ${mode}`, board, build, resolve(out, `${name}-${mode}.png`));
  await page.close();
}

/** Every row's height, and how far in its name starts for how many rows hold it. */
const measured = (page: Page) =>
  page.locator(".kd-tree-row").evaluateAll((rows) => {
    const steps = rows.map((row) => {
      const first = row.querySelector("svg, input") as Element;
      const left = first.getBoundingClientRect().left - (row.parentElement as Element).getBoundingClientRect().left;
      return left - 12 * Number(getComputedStyle(row).getPropertyValue("--depth"));
    });
    return { heights: [...new Set(rows.map((r) => r.getBoundingClientRect().height))], steps: [...new Set(steps)] };
  });

describe("the file tree beside its boards", () => {
  for (const mode of ["mocha", "latte"] as const) {
    it(`shoots FT-session in ${mode}`, async () => {
      const page = await open("session", mode);
      expect(await measured(page)).toEqual({ heights: [22], steps: [11] });
      await compare(page, "session", "FT-session", mode);
    }, 60_000);

    it(`shoots FT-suggested and FT-folders in ${mode}`, async () => {
      const page = await open("pull", mode);
      expect(await measured(page)).toEqual({ heights: [22], steps: [11] });
      await compare(page, "pull", "FT-suggested", mode);
      const folders = await open("pull", mode);
      await folders.getByRole("button", { name: "Folders" }).click();
      await compare(folders, "pull", "FT-folders", mode);
    }, 60_000);
  }
});

const scrollDiffs = (page: Page, top: number) =>
  page.locator(".kd-review-diffs").evaluate((diffs, y) => diffs.scrollTo(0, y), top);

/** Where the marked row is in the list, how far the list is scrolled, and how far the mark is from the row. */
const marked = (page: Page) =>
  page.locator("li[data-here]").evaluate((row) => {
    const rows = row.parentElement as HTMLElement;
    const list = rows.parentElement as HTMLElement;
    const [at, box] = [row.getBoundingClientRect(), list.getBoundingClientRect()];
    const mark = getComputedStyle(rows, "::before");
    const top = rows.getBoundingClientRect().top + Number.parseFloat(mark.top) + new DOMMatrix(mark.transform).m42;
    return {
      name: row.querySelector(".kd-file-name, .kd-tree-name")?.textContent,
      inSight: at.top >= box.top && at.bottom <= box.bottom,
      scrolled: list.scrollTop,
      off: [top - at.top, Number.parseFloat(mark.height) - at.height, Number.parseFloat(mark.width) - at.width],
    };
  });

/** The least contrast of the marked row's words with its fill. */
const contrast = (page: Page) =>
  page.locator("li[data-here]").evaluate((row) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const light = (colour: string) => {
      if (!canvas) throw new Error("No canvas");
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const fill = light(getComputedStyle(row.parentElement as Element, "::before").backgroundColor);
    const words = [...row.querySelectorAll("span")].filter((el) => el.childElementCount === 0 && el.textContent);
    return Math.min(
      ...words.map((el) => {
        const [a, b] = [fill, light(getComputedStyle(el).color)].sort((x, y) => y - x) as [number, number];
        return (a + 0.05) / (b + 0.05);
      }),
    );
  });

/** The time the mark's glide takes as the diffs go to `top`, once their scroll has been seen; null when it jumps. */
const glide = async (page: Page, top: number) => {
  await scrollDiffs(page, top);
  return page.locator(".kd-tree").evaluate(async (rows) => {
    await new Promise((seen) => requestAnimationFrame(() => requestAnimationFrame(seen)));
    const [move] = rows.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition);
    return move?.effect?.getTiming().duration ?? null;
  });
};

describe("the mark on the file in view", () => {
  for (const kind of ["session", "pull"] as const) {
    it(`lies on its row, and the list follows it, in a ${kind}'s review`, async () => {
      const page = await open(kind, "latte");
      expect(await marked(page)).toEqual({ name: FIRST[kind], inSight: true, scrolled: 0, off: [0, 0, 0] });
      expect(await contrast(page)).toBeGreaterThanOrEqual(4.5);
      expect(await glide(page, 12_000)).toBeNull();
      const far = await marked(page);
      expect(far).toMatchObject({ inSight: true, off: [0, 0, 0] });
      expect(far.name).not.toBe(FIRST[kind]);
      // A list you scroll yourself stays there, until the diffs move to another file.
      await page.locator(".kd-review-files-list").evaluate((list) => list.scrollTo(0, 0));
      await scrollDiffs(page, 12_001);
      await page.waitForTimeout(100);
      expect((await marked(page)).scrolled).toBe(0);
      await scrollDiffs(page, 0);
      await expect.poll(() => marked(page)).toEqual({ name: FIRST[kind], inSight: true, scrolled: 0, off: [0, 0, 0] });
      await page.close();
    });
  }

  it("glides from row to row, and the list with it", async () => {
    const page = await open("session", "mocha", { motion: true });
    expect(await glide(page, 12_000)).toBe(200);
    await expect.poll(() => marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("follows the diffs in a narrow window, where they scroll under the list", async () => {
    const page = await open("session", "mocha");
    await page.setViewportSize({ width: 900, height: 900 });
    await scrollDiffs(page, 12_000);
    await expect.poll(async () => (await marked(page)).name).not.toBe(FIRST.session);
    expect(await marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("opens the Files panel of a narrow pull request review without a read on the file in view", async () => {
    // Without a read there is no switch over the list, so its first row is the panel's first button.
    const { inbox } = orchard;
    if (inbox.state !== "synced") throw new Error("The boards' example has no inbox");
    const data = { ...orchard, inbox: { ...inbox, pulls: inbox.pulls.map((p) => ({ ...p, firstRead: null })) } };
    const page = await open("pull", "mocha", { data });
    await page.setViewportSize({ width: 900, height: 900 });
    await scrollDiffs(page, 12_000);
    await page
      .getByRole("button", { name: /^Files/ })
      .last()
      .click();
    await expect.poll(() => marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    expect((await marked(page)).scrolled).toBeGreaterThan(0);
    await page.close();
  });

  it("is in sight again once a filter without it is cleared", async () => {
    const page = await open("session", "mocha");
    const filter = page.getByRole("searchbox", { name: "Filter files" });
    await filter.fill("CHANGELOG");
    await scrollDiffs(page, 12_000);
    await expect.poll(() => page.locator("li[data-here]").count()).toBe(0);
    await filter.fill("");
    expect(await marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("opens the list on the file in view when the order of the files is switched", async () => {
    const page = await open("pull", "mocha");
    await scrollDiffs(page, 6000);
    await page.locator("li[data-here]", { hasText: "RoomFullException.cs" }).waitFor();
    await page.getByRole("button", { name: "Folders" }).click();
    await expect.poll(() => marked(page)).toMatchObject({ name: "RoomFullException.cs", inSight: true });
    await page.close();
  });
});
