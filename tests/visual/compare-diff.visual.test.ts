import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installBridge, windowReady } from "./bridge.js";
import { allocator, DRAFT, PATH } from "./diff-data.js";
import { sideBySide } from "./side-by-side.js";

/**
 * The diff's part of `npm run compare`: a review with the DX boards' own file, shot at 1440×900 in Mocha and Latte beside
 * the board. The colours the board gives a line are measured too, since a grey a shade off looks right in a picture.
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
    preview: { port: 4188, strictPort: false },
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

/** Opens the review as the board has it: one draft of yours, one suggestion of Claude's. */
async function open(mode: "mocha" | "latte"): Promise<{ page: Page; article: Locator }> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, allocator);
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+p");
  await page.getByRole("button", { name: "Start review" }).click();
  const article = page.getByRole("article", { name: PATH });
  await article.locator(".kd-code").first().waitFor();
  await article.getByRole("button", { name: "Comment on line 37", exact: true }).click();
  await page.keyboard.type(DRAFT);
  await article.getByRole("button", { name: /Add to my review/ }).click();
  await article.getByText(DRAFT).waitFor();
  return { page, article };
}

/** A computed colour as hex. */
const colour = (part: Locator, property: "color" | "backgroundColor") =>
  part.evaluate((el, name) => {
    const [r = 0, g = 0, b = 0] = getComputedStyle(el)[name].match(/\d+/g)?.map(Number) ?? [];
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  }, property);

const LINES = {
  mocha: { add: "#182c1f", del: "#371e24", addWord: "#1c472a", delWord: "#5f2935" },
  latte: { add: "#dcf7e1", del: "#ffe3e6", addWord: "#b9eec2", delWord: "#ffc7cd" },
};

describe("the diff beside its board", () => {
  for (const mode of ["mocha", "latte"] as const) {
    it(`shoots DX-diff and measures its lines in ${mode}`, async () => {
      const { page, article } = await open(mode);
      const row = (kind: string, text: string) =>
        article.locator(`.kd-diff-line[data-kind="${kind}"]`, { hasText: text });
      const removed = row("del", "Chunk(40)");
      const added = row("add", "Chunk(MaxCratesPerPallet)");
      expect({
        add: await colour(added, "backgroundColor"),
        del: await colour(removed, "backgroundColor"),
        addWord: await colour(added.locator(".kd-diff-mark"), "backgroundColor"),
        delWord: await colour(removed.locator(".kd-diff-mark"), "backgroundColor"),
      }).toEqual(LINES[mode]);

      await article.locator("..").evaluate((diffs) => diffs.scrollTo(0, 0));
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.mouse.move(5, 5);
      const build = await page.screenshot({ path: resolve(out, "build", `DX-diff-${mode}.png`) });
      const board = readFileSync(resolve(boards, `DX-diff-${mode}.png`));
      await sideBySide(page, `DX-diff, ${mode}`, board, build, resolve(out, `DX-diff-${mode}.png`));
      await page.close();
    }, 60_000);
  }
});
