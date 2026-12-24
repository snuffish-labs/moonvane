import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installBridge, windowReady } from "./bridge.js";
import { railData } from "./rail-data.js";
import { sideBySide } from "./side-by-side.js";

/**
 * The rail's part of `npm run compare`: the sidebar folded with 3, 10 and 25 sessions, in Mocha and Latte, beside the
 * SR boards, which are the left 400px of the window.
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
    preview: { port: 4410, strictPort: false },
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

// Drawn before workspaces that need you came first: the boards have Date before Cart.
const WORDS = {
  3: ["Login", "Cart", "Date"],
  10: ["Login", "Cart", "Date", "Shop", "Export", "Search", "Checkout", "Webhook"],
};

describe("the sidebar's rail beside its boards", () => {
  for (const mode of ["mocha", "latte"] as const) {
    for (const count of [3, 10, 25] as const) {
      it(`tells ${count} sessions apart by a word each, in ${mode}`, async () => {
        const page = await browser.newPage({
          viewport: { width: 1000, height: 800 },
          deviceScaleFactor: 2,
          colorScheme: mode === "mocha" ? "dark" : "light",
          reducedMotion: "reduce",
          // The boards are drawn on a Mac.
          userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        });
        await page.addInitScript(installBridge, railData(count));
        await page.addInitScript(() => localStorage.setItem("moonvane.sidebar.rail", "true"));
        await page.goto(url);
        await windowReady(page);
        await page.keyboard.press("Meta+3");
        await page.locator('.kd-session[aria-current="true"]').waitFor();
        const name = `SR-rail-${count}-${mode}`;
        const clip = { x: 0, y: 0, width: 400, height: 800 };
        const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
        const words = page.locator(".kd-rail-word");
        const said = await words.allTextContents();
        if (count === 25) expect(new Set(said).size).toBe(said.length);
        else expect(said).toEqual(WORDS[count]);
        // A ring and its word stand in the middle of the rail, also where the list scrolls.
        const middles = await words.evaluateAll((all) =>
          all.map((word) => {
            const { left, right } = word.getBoundingClientRect();
            return (left + right) / 2;
          }),
        );
        for (const middle of middles) expect(Math.abs(middle - 25.5)).toBeLessThanOrEqual(1);
        const waiting = page.locator(".kd-sidebar-count").first();
        expect(await waiting.textContent()).toBe("2");
        const { x = 0, width = 0 } = (await waiting.boundingBox()) ?? {};
        expect(x + width).toBeLessThanOrEqual(51);
        await page.addScriptTag({ content: axe.source });
        const results = (await page.evaluate("axe.run('.kd-sidebar')")) as axe.AxeResults;
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
        await sideBySide(
          page,
          name,
          readFileSync(resolve(boards, `${name}.png`)),
          build,
          resolve(out, `${name}.png`),
          400,
          800,
        );
        await page.close();
      });
    }
  }
});
