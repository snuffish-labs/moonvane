import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Opens the built component gallery (`npm run gallery`) in Chromium at 1440×900, saves a screenshot of each mode to
 * dist/screenshots, and runs axe over the page. CI sets CHROMIUM_PATH to the runner's Chrome.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4173, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("vite preview printed no local URL");
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  // Reduced motion holds the spinners still, so screenshots and contrast are the same on every run.
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(url);
  await page.evaluate("document.fonts.ready");
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe("the component gallery", () => {
  it.each(["mocha", "latte"])("has a screenshot in %s", async (mode) => {
    const theme = page.locator(`[data-theme="${mode}"]`);
    expect(await theme.count()).toBe(1);
    await theme.screenshot({ path: resolve(shots, `gallery-${mode}.png`) });
  });

  it("lists the slash commands that match what's typed, prefix matches first", async () => {
    const box = page.locator('[data-theme="mocha"] .kd-composer-box').first();
    await box.fill("/re");
    const menu = page.getByRole("listbox", { name: "Slash commands" });
    expect(await menu.getByRole("option").allTextContents()).toEqual([
      "/reviewReview the current diff",
      "/code-review[effort] [target]Review a pull request for bugs",
    ]);
    await page.screenshot({ path: resolve(shots, "slash-menu.png") });
    await box.press("Escape");
    await box.fill("");
  });

  it("has no serious or critical axe issues in either mode", async () => {
    await page.addScriptTag({ content: axe.source });
    // A string script: tests typecheck without the DOM lib's window.axe.
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    const issues = results.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`));
    expect(issues).toEqual([]);
  });
});
