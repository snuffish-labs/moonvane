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

const REVIEW = { session: "Review changes", pull: "Review !2104" };

/** Opens the boards' files in a review that is 1440×900 inside its window, with the boards' files viewed. */
async function open(kind: "session" | "pull", mode: "mocha" | "latte"): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, orchard);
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
  await page.locator(".kd-review-diffs").evaluate((diffs) => diffs.scrollTo(0, 0));
  return page;
}

/** Shoots the review and lays it beside its board. */
async function compare(page: Page, kind: "session" | "pull", name: string, mode: "mocha" | "latte") {
  // The boards have the focus nowhere, but for the filter's.
  await page.evaluate(() => document.querySelector<HTMLElement>(":focus:not([type=search])")?.blur());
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

    it(`shoots FT-filter and FT-no-match in ${mode}`, async () => {
      const page = await open("session", mode);
      await page.keyboard.press("Meta+p");
      await page.keyboard.type("harv");
      await page.getByText("16 of 48", { exact: true }).waitFor();
      expect((await measured(page)).heights).toEqual([22]);
      await compare(page, "session", "FT-filter", mode);
      const none = await open("session", mode);
      await none.keyboard.press("Meta+p");
      await none.keyboard.type("zzzz");
      await none.getByRole("button", { name: "Clear filter" }).waitFor();
      await compare(none, "session", "FT-no-match", mode);
    }, 60_000);
  }

  it("leaves the filter for the review with a second Esc", async () => {
    const page = await open("pull", "mocha");
    await page.keyboard.press("/");
    await page.keyboard.type("harv");
    const at = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    await page.keyboard.press("Escape");
    expect(await at()).toBe("Filter files");
    expect(await page.getByRole("searchbox", { name: "Filter files" }).inputValue()).toBe("");
    await page.keyboard.press("Escape");
    expect(await at()).toBe("Review !2104");
    await page.close();
  }, 60_000);
});
