import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { railData } from "../../src/renderer/example/rail-data.js";
import { drawn } from "./drawn.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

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

/** What the boards point at. */
const POINTED = { 3: ".kd-sidebar-entry", 10: ".kd-session:has-text('Cart total')", 25: ".kd-workspace-row" };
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
        await page.locator(`.kd-sidebar ${POINTED[count]}`).first().hover();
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
        const waiting = page.locator(".kd-rail-count");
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

  it("shows what a row or an entry says while you point at it or reach it by key, and works from there", async () => {
    const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, reducedMotion: "reduce" });
    await page.addInitScript(installBridge, railData(10));
    await page.addInitScript(() => localStorage.setItem("moonvane.sidebar.rail", "true"));
    await page.goto(url);
    await windowReady(page);
    const row = page.locator(".kd-sidebar .kd-session", { hasText: "Cart total rounding" });
    const card = row.locator(".kd-session-words");
    const width = (of = card) => of.evaluate((el) => (el as HTMLElement).offsetWidth);
    expect(await width()).toBe(1);
    // Clipped or not, a screen reader hears it all.
    const heard = /^Cart total rounding (Ctrl|⌘)2 Question · now ~\/code\/shop-web$/;
    expect(await page.getByRole("button", { name: heard }).count()).toBe(1);
    await row.hover();
    expect(await width()).toBe(240);
    expect(await card.innerText()).toMatch(/^Cart total rounding\s+(Ctrl|⌘)2\s+Question · now\s+~\/code\/shop-web$/);
    // The pointer gets to the card, and a click there opens the session.
    await page.mouse.move(56, 337);
    await card.hover();
    await page.mouse.down();
    await drawn(page);
    await page.mouse.up();
    expect(await row.getAttribute("aria-current")).toBe("true");
    await page.mouse.move(700, 300);
    await expect.poll(() => width()).toBe(1);
    // It comes in each time, where motion isn't reduced.
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const comesIn = () => card.evaluate((el) => el.getAnimations().length);
    expect(await comesIn()).toBe(0);
    await row.hover();
    expect(await comesIn()).toBe(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.mouse.move(700, 300);
    // By key: the card of the row in focus, and one card where the pointer is on another.
    await row.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+Tab");
    const focused = page.locator(".kd-sidebar button:focus > .kd-session-words");
    await expect.poll(() => width(focused)).toBe(240);
    await page.locator(".kd-sidebar-more").hover();
    await expect.poll(() => width(focused)).toBe(1);
    expect(await width(page.locator(".kd-sidebar-more > .kd-sidebar-words"))).toBe(240);
    // Its right-click menu takes the card's place.
    await row.click({ button: "right" });
    await page.getByRole("menuitem", { name: /^Rename/ }).waitFor();
    expect(await width()).toBe(1);
    await page.keyboard.press("Escape");
    // Dragged: a gap where it lands, and no card over the panes.
    const from = await row.boundingBox();
    if (!from) throw new Error("The row isn't drawn");
    await page.mouse.move(from.x + 20, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
    await page.locator("[data-dragged]").waitFor();
    await expect.poll(() => width()).toBe(1);
    // The title bar says where it can go, also in a window this narrow.
    const hint = page.locator(".kd-titlebar-drag");
    expect(await hint.evaluate((el) => el.clientWidth)).toBeGreaterThan(150);
    await page.screenshot({ path: resolve(out, "build", "SR-rail-drag.png") });
    await page.mouse.up();
    // A session that shares its workspace: a drop place that fits the rail.
    await page.locator(".kd-workspace-row").first().hover();
    const member = await page.locator(".kd-workspace-member:visible").first().boundingBox();
    if (!member) throw new Error("The slide-out isn't drawn");
    await page.mouse.move(member.x + 40, member.y + 10);
    await page.mouse.down();
    await page.mouse.move(member.x + 60, member.y + 30, { steps: 4 });
    const own = page.getByText("Drop here for its own row");
    await own.waitFor();
    expect(await own.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().width <= 44)).toBe(
      true,
    );
    await page.mouse.up();
    await page.close();
  }, 60_000);
});
