import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Claude's drawings in the built component gallery, in Mocha and Latte. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let page: Page;

const drawingsIn = (mode: "mocha" | "latte") => `[data-theme="${mode}"] section.kd-surf[aria-label="Drawings"]`;

beforeAll(async () => {
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4177, strictPort: false } });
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

describe("drawings", () => {
  it.each(["mocha", "latte"] as const)("fill the stage, up to half again their own size, in %s", async (mode) => {
    const selector = drawingsIn(mode);
    const surf = page.locator(selector);
    const picture = surf.getByRole("img", { name: /^An order goes from a phone/ });
    const sizes: number[] = [];
    for (const width of [1000, 536, 300]) {
      await surf.evaluate((el, w) => {
        el.style.width = `${w}px`;
        el.style.boxSizing = "border-box";
      }, width);
      const box = await picture.boundingBox();
      sizes.push(Math.round(box?.width ?? 0));
      // As drawn: 520 by 640.
      expect((box?.height ?? 0) / (box?.width ?? 1)).toBeCloseTo(640 / 520, 2);
      expect(await surf.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await surf.screenshot({ path: resolve(shots, `surface-drawing-${width}-${mode}.png`) });
    }
    expect(sizes[0]).toBe(780);
    expect(sizes[1]).toBeGreaterThan(450);
    // Three quarters of its own size, and the rest is a scroll away.
    expect(sizes[2]).toBe(390);

    const results = (await page.evaluate(
      `(async () => axe.run(document.querySelector(${JSON.stringify(selector)})))()`,
    )) as axe.AxeResults;
    const issues = results.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(" ")} ${n.failureSummary ?? ""}`));
    expect(issues).toEqual([]);
  });

  it("are painted in each theme's own colours", async () => {
    const paint = (mode: "mocha" | "latte") =>
      page.evaluate((selector) => {
        const surf = document.querySelector(selector);
        const stroke = surf?.querySelector("svg defs path[stroke-width]");
        const token = document.createElement("i");
        token.style.color = "var(--accent)";
        surf?.append(token);
        const colours = [stroke ? getComputedStyle(stroke).stroke : "none", getComputedStyle(token).color];
        token.remove();
        return colours;
      }, drawingsIn(mode));
    const [mocha, latte] = [await paint("mocha"), await paint("latte")];
    expect(mocha[0]).toBe(mocha[1]);
    expect(latte[0]).toBe(latte[1]);
    expect(mocha[0]).not.toBe(latte[0]);
  });
  it("keep a fill of none that the whole picture has", async () => {
    const picture = page.locator(drawingsIn("mocha")).getByRole("img", { name: "A crate, 38 cm wide" });
    expect(await picture.evaluate((svg) => getComputedStyle(svg).fill)).toBe("none");
  });
  it("move when you play them, and stop where you pause them", async () => {
    const belt = page.locator('[data-theme="mocha"]').getByRole("figure", { name: "The belt at Crate Yard" });
    const at = () =>
      belt
        .locator("use")
        .first()
        .evaluate((el: SVGGraphicsElement) => el.getScreenCTM()?.e ?? 0);
    const still = await at();
    await page.waitForTimeout(200);
    expect(await at()).toBe(still);

    await belt.getByRole("button", { name: "Play" }).click();
    await expect.poll(at).not.toBe(still);
    await belt.getByRole("button", { name: "Pause" }).click();
    const paused = await at();
    await page.waitForTimeout(200);
    expect(await at()).toBe(paused);
  });
});
