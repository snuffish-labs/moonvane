import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** A surface's decisions in the built component gallery, used with a real keyboard, in both Mocha and Latte. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let page: Page;

async function expectNoSeriousAxe(selector: string): Promise<void> {
  const results = (await page.evaluate(
    `(async () => axe.run(document.querySelector(${JSON.stringify(selector)})))()`,
  )) as axe.AxeResults;
  const issues = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`));
  expect(issues).toEqual([]);
}

function surfaceIn(mode: "mocha" | "latte", title: string): { locator: Locator; selector: string } {
  const selector = `[data-theme="${mode}"] section.kd-surf[aria-label="${title}"]`;
  return { locator: page.locator(selector), selector };
}

beforeAll(async () => {
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4350, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("vite preview printed no local URL");
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(url);
  await page.evaluate("document.fonts.ready");
  await page.addScriptTag({ content: axe.source });
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe("surface decisions", () => {
  it.each(["mocha", "latte"] as const)(
    "changes a score and picks an option with the keyboard alone in %s",
    async (mode) => {
      const { locator: surf, selector } = surfaceIn(mode, "Decisions");
      await surf.scrollIntoViewIfNeeded();
      const score = surf.getByRole("combobox", { name: "Score Canary on Clarity" });
      await score.focus();
      await page.keyboard.press("ArrowDown");
      expect(await score.inputValue()).toBe("5");
      expect(await surf.getByText("was 4").isVisible()).toBe(true);
      // The select is unseen, so what lies under it has to show the focus.
      expect(
        await surf
          .locator(".kd-surf-score")
          .first()
          .evaluate((el) => getComputedStyle(el).outlineStyle),
      ).toBe("solid");
      await surf.getByRole("radio", { name: /Blue/ }).focus();
      await page.keyboard.press("Space");
      expect(await surf.getByRole("radio", { name: /Blue/ }).isChecked()).toBe(true);
      const option = surf.locator(".kd-surf-option").nth(1);
      expect(await option.getAttribute("data-picked")).toBe("true");
      expect(await option.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
      await expectNoSeriousAxe(selector);
      await surf.screenshot({ path: resolve(shots, `surface-decisions-${mode}.png`) });
      await surf.getByRole("button", { name: "Show combined" }).click();
      await expectNoSeriousAxe(selector);
      await surf.screenshot({ path: resolve(shots, `surface-decisions-combined-${mode}.png`) });
      await surf.getByRole("button", { name: "Show options" }).click();
    },
    15_000,
  );

  it.each(["mocha", "latte"] as const)(
    "fits long titles and scores out of ten from 300px up in %s",
    async (mode) => {
      const { locator: surf, selector } = surfaceIn(mode, "Decisions with long content");
      const columns = surf.locator(".kd-surf-matrix thead");
      for (const [width, inColumns] of [
        [300, false],
        [600, false],
        [1000, true],
      ] as const) {
        await surf.evaluate((el, w) => Object.assign(el.style, { width: `${w}px`, boxSizing: "border-box" }), width);
        const past = await surf.evaluate((el) => {
          const right = el.getBoundingClientRect().right;
          return [...el.querySelectorAll("*")]
            .filter((part) => !part.closest(".kd-surf-pre, .kd-sr-only, .kd-surf-accept"))
            .filter((part) => part.getBoundingClientRect().right > right || part.scrollWidth > part.clientWidth + 1)
            .filter((part) => part.clientWidth > 0)
            .map((part) => part.className);
        });
        expect(past, `${width}px`).toEqual([]);
        expect(await columns.isVisible(), `${width}px`).toBe(inColumns);
        await expectNoSeriousAxe(selector);
      }
      // In a stack in a row, a matrix keeps the room it would have had alone.
      const [alone, inRow] = await surf.locator(".kd-surf-matrix-wrap").evaluate((matrix) => {
        const before = matrix.getBoundingClientRect().width;
        const row = document.createElement("div");
        row.className = "kd-surf-hstack";
        const stack = document.createElement("div");
        stack.className = "kd-surf-vstack";
        matrix.replaceWith(row);
        row.append(stack);
        stack.append(matrix);
        const after = matrix.getBoundingClientRect().width;
        row.replaceWith(matrix);
        return [before, after];
      });
      expect(inRow).toBe(alone);
      await surf.evaluate((el) => el.removeAttribute("style"));
    },
    15_000,
  );
});
