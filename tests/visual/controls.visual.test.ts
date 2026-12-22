import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** A surface's controls in the built component gallery, used with a real keyboard, in both Mocha and Latte. */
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
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4320, strictPort: false } });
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

describe("surface controls", () => {
  it.each(["mocha", "latte"] as const)(
    "writes each control with the keyboard alone in %s",
    async (mode) => {
      const { locator: surf, selector } = surfaceIn(mode, "Controls");
      await surf.scrollIntoViewIfNeeded();
      await surf.getByRole("textbox", { name: "Filter suites" }).focus();
      await page.keyboard.type("core");
      await page.keyboard.press("Tab");
      await page.keyboard.type("One\nTwo");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Space");
      await page.keyboard.press("Tab");
      await page.keyboard.type("Comf");
      await page.keyboard.press("Tab");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Tab");
      await page.keyboard.press("ArrowRight");
      expect(await surf.getByLabel("Filter suites").inputValue()).toBe("core");
      expect(await surf.getByLabel("What should the message say?").inputValue()).toBe("One\nTwo");
      expect(await surf.getByRole("switch", { name: "Show passed suites" }).isChecked()).toBe(false);
      expect(await surf.getByRole("switch", { name: "Follow the log" }).isChecked()).toBe(true);
      expect(await surf.getByRole("combobox", { name: "Density" }).inputValue()).toBe("Comfortable");
      expect(await surf.getByRole("slider", { name: /^Coverage floor/ }).inputValue()).toBe("61");
      expect(await surf.getByRole("tab", { name: "Waiting" }).getAttribute("aria-selected")).toBe("true");
      await expectNoSeriousAxe(selector);
      await surf.screenshot({ path: resolve(shots, `surface-controls-${mode}.png`) });
    },
    15_000,
  );

  it.each(["mocha", "latte"] as const)(
    "fits a 300px stage, and reads while pointed at, in %s",
    async (mode) => {
      const { locator: surf, selector } = surfaceIn(mode, "Controls");
      await surf.evaluate((el) => Object.assign(el.style, { width: "300px" }));
      const past = await surf.evaluate((el) => {
        const right = el.getBoundingClientRect().right;
        return [...el.querySelectorAll("*")]
          .filter((part) => part.getBoundingClientRect().right > right || part.scrollWidth > part.clientWidth + 1)
          .filter((part) => part.clientWidth > 0)
          .map((part) => part.className);
      });
      expect(past).toEqual([]);
      // On the surface progress is a tile; in one it has no ground, and a field sinks.
      const ground = (part: Locator) => part.evaluate((el) => getComputedStyle(el).backgroundColor);
      const card = surf.locator(".kd-surf-card");
      expect(await ground(surf.locator(".kd-surf-progress").first())).toBe(await ground(card));
      expect(await ground(card.locator(".kd-surf-progress"))).toBe("rgba(0, 0, 0, 0)");
      expect(await ground(card.getByLabel("Search jobs"))).not.toBe(await ground(card));
      for (const name of ["Cancel the run", "Copy"]) {
        await surf.getByRole("button", { name }).hover();
        await expectNoSeriousAxe(selector);
      }
      await surf.screenshot({ path: resolve(shots, `surface-controls-narrow-${mode}.png`) });
      await surf.evaluate((el) => el.removeAttribute("style"));
    },
    15_000,
  );
});
