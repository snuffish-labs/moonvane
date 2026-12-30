import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Charts, sparklines and diagrams in the built component gallery, in Mocha and Latte. */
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
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4176, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("vite preview printed no local URL");
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(url);
  await page.evaluate("document.fonts.ready");
  await page.addScriptTag({ content: axe.source });
  // axe and a screenshot read the whole page, and the gallery has over thirty times this surface's elements. Its Latte
  // half also covers a wide surface in Mocha. It is taken out whole, since React still updates what is in it.
  await page.locator('section.kd-surf[aria-label="Numbers and diagrams"]').evaluateAll((surfaces) => {
    const themes = surfaces.map((surface) => {
      const theme = surface.closest("[data-theme]")?.cloneNode(false) as Element | undefined;
      if (!theme) throw new Error("the surface stands in no theme");
      theme.append(surface);
      return theme;
    });
    document.body.replaceChildren(...themes);
  });
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe("numbers and diagrams", () => {
  it.each(["mocha", "latte"] as const)(
    "stand on tiles and stay in the surface at every width in %s",
    async (mode) => {
      const { locator: surf, selector } = surfaceIn(mode, "Numbers and diagrams");
      await surf.scrollIntoViewIfNeeded();
      const ship = surf.getByRole("figure", { name: "How a pull request ships" });
      const place = (name: string) =>
        ship
          .locator(".kd-surf-flow-node", { hasText: name })
          .evaluate((el: HTMLElement) => [el.offsetLeft, el.offsetTop]);
      const scrolls = () => ship.locator(".kd-surf-flow-scroll").evaluate((el) => el.scrollWidth > el.clientWidth);
      for (const width of [1000, 600, 300]) {
        await surf.evaluate((el, w) => {
          el.style.width = `${w}px`;
          el.style.boxSizing = "border-box";
        }, width);
        // The observer turns the diagram a frame after the width changes.
        await page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
        const spill = await surf.evaluate((el) => {
          const edge = el.getBoundingClientRect().right;
          const parts = [...el.querySelectorAll(":is(.kd-surf-sparkline, .kd-surf-chart, .kd-surf-flow) *")];
          return parts.filter((p) => p.getBoundingClientRect().right > edge).map((p) => p.className);
        });
        expect(spill).toEqual([]);
        const [opened, main] = [await place("Opened"), await place("main")];
        const down = (main[1] ?? 0) - (opened[1] ?? 0) > (main[0] ?? 0) - (opened[0] ?? 0);
        expect([width, down]).toEqual([width, width < 700]);
        expect(await scrolls()).toBe(false);
        await expectNoSeriousAxe(selector);
        await surf.screenshot({ path: resolve(shots, `surface-numbers-${width}-${mode}.png`) });
      }
      await surf.evaluate((el) => {
        el.style.removeProperty("width");
        el.style.removeProperty("box-sizing");
      });
      // axe reads the whole surface at three widths.
    },
    30_000,
  );

  it("take the ground of the card they are in, and none in a mockup", async () => {
    const { locator: surf } = surfaceIn("mocha", "Numbers and diagrams");
    const grounds = (part: Locator) => part.evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor));
    const kinds = ":is(.kd-surf-sparkline, .kd-surf-chart, .kd-surf-flow)";
    const clear = "rgba(0, 0, 0, 0)";
    expect(await grounds(surf.locator(`.kd-surf-card ${kinds}`))).toEqual([clear, clear, clear]);
    expect(await grounds(surf.locator(`.kd-surf-frame ${kinds}`))).toEqual([clear, clear]);
    expect(await grounds(surf.locator(".kd-surf-chart .kd-surf-table-wrap").first())).toEqual([clear]);
    expect(await grounds(surf.getByRole("figure", { name: "Builds a day" }))).not.toEqual([clear]);
  });
});
