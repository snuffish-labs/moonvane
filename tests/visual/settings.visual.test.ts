import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SECTIONS } from "../../src/renderer/settings/sections.js";
import { brokenLabels } from "./labels.js";
import { settingsStub, showSettings } from "./settings-bridge.js";

/**
 * Opens Settings in the built window (`npm run build`'s dist/renderer) in Chromium at 1120×800, with a stub of main's
 * bridge, and screenshots each section in Mocha and Latte to dist/screenshots, then runs axe over each.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4174, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = local;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("Settings in %s", (mode, colorScheme) => {
  it("has a screenshot of each section and no serious or critical axe issues", async () => {
    // Reduced motion holds anything moving still, so screenshots and contrast are the same on every run.
    const page = await browser.newPage({
      viewport: { width: 1120, height: 800 },
      colorScheme,
      reducedMotion: "reduce",
      // A Mac's keys (⌘F) in the shots, as the guide that shows them names them.
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await showSettings(page, url, "General");
    await page.addScriptTag({ content: axe.source });
    const issues: string[] = [];
    for (const section of SECTIONS) {
      await page.getByRole("button", { name: section.title, exact: true }).click();
      await page.getByRole("heading", { level: 1, name: section.title }).waitFor();
      for (const width of [720, 1120]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await brokenLabels(page), `${section.id} at ${width}px`).toEqual([]);
      }
      await page.screenshot({ path: resolve(shots, `settings-${section.id}-${mode}.png`) });
      if (section.id === "accounts") {
        await page.getByRole("button", { name: "Sign out", exact: true }).click();
        await page.getByText("2 changes still wait to go out").waitFor();
        await page.screenshot({ path: resolve(shots, `settings-sign-out-${mode}.png`) });
      }
      // A string script: tests typecheck without the DOM lib's window.axe.
      // The others are on the page too, and get their own turn.
      const parts = JSON.stringify([[".kd-settings-nav"], [`[data-section="${section.id}"]`]]);
      const results = (await page.evaluate(`axe.run({ include: ${parts} })`)) as axe.AxeResults;
      issues.push(
        ...results.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .flatMap((v) =>
            v.nodes.map((n) => `${section.id}: ${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`),
          ),
      );
    }
    await page.close();
    expect(issues).toEqual([]);
  }, 60_000);

  it("draws the custom text size's box as tall as the buttons beside it, with room for three digits", async () => {
    const page = await browser.newPage({
      viewport: { width: 1120, height: 800 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const custom = `(() => {
      const { settings } = window.moonvane;
      const { onChange } = settings;
      settings.onChange = (fn) => onChange((s) => fn({ ...s, textSize: 150 }));
    })()`;
    await showSettings(page, url, "Appearance", [settingsStub, custom]);
    const row = page.locator(".kd-text-size");
    // Read at once: a section further up can still move the page while it loads.
    const [buttons, box] = await row.evaluate((el) =>
      [".kd-segmented", ".kd-text-percent"].map((part) => {
        const { y, height } = (el.querySelector(part) as Element).getBoundingClientRect();
        return [y, height];
      }),
    );
    expect(box).toEqual(buttons);
    const input = row.getByRole("spinbutton");
    expect(await input.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: resolve(shots, `settings-text-size-custom-${mode}.png`) });
    await page.close();
  });

  it("renders Settings Appearance cleanly at 800×800 without horizontal overflow", async () => {
    const page = await browser.newPage({
      viewport: { width: 800, height: 800 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await showSettings(page, url, "Appearance");
    const overflow = await page.evaluate(() => {
      const main = document.querySelector(".kd-settings-main");
      const nav = document.querySelector(".kd-settings-nav");
      return {
        navWidth: nav ? Math.round(nav.getBoundingClientRect().width) : 0,
        mainOverflow: main ? main.scrollWidth > main.clientWidth : true,
        docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    expect(overflow.navWidth).toBe(200);
    expect(overflow.mainOverflow).toBe(false);
    expect(overflow.docOverflow).toBe(false);
    await page.screenshot({ path: resolve(shots, `settings-appearance-narrow-${mode}.png`) });
    await page.getByRole("button", { name: "Sessions", exact: true }).click();
    await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
    const sessionsOverflow = await page.evaluate(() => {
      const main = document.querySelector(".kd-settings-main");
      return main ? main.scrollWidth > main.clientWidth : true;
    });
    expect(sessionsOverflow).toBe(false);
    await page.screenshot({ path: resolve(shots, `settings-sessions-narrow-${mode}.png`) });
    await page.close();
  });
});
