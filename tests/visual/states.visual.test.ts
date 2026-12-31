import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import type { Browser, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { keepOnly } from "./gallery-parts.js";
import { launch } from "./pages.js";

/** Every surface in the built component gallery, at the widths a stage has, and the states a surface can be in. */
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

const surfacesIn = (mode: string) => page.locator(`[data-theme="${mode}"] .gallery-chat > section.kd-surf`);
const surfaceIn = (mode: string, title: string) =>
  page.locator(`[data-theme="${mode}"] section.kd-surf[aria-label="${title}"]`);

beforeAll(async () => {
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4370, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("vite preview printed no local URL");
  browser = await launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(url);
  await page.evaluate("document.fonts.ready");
  await page.addScriptTag({ content: axe.source });
  await keepOnly(page, ".gallery-chat > section.kd-surf");
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

/** What runs past each surface's edge, or is cut off inside it. Code and a wide diagram scroll, and Accept shortens its option. */
const spills = (mode: string, width: number) =>
  surfacesIn(mode).evaluateAll(
    (all, w) =>
      all.flatMap((surface) => {
        Object.assign((surface as HTMLElement).style, { width: `${w}px`, boxSizing: "border-box" });
        const { right } = surface.getBoundingClientRect();
        return [...surface.querySelectorAll("*")]
          .filter(
            (part) =>
              !part.closest(".kd-surf-pre, .kd-surf-flow-scroll, .kd-surf-flow-source, .kd-surf-accept, .kd-sr-only"),
          )
          .filter((part) => {
            const cuts = getComputedStyle(part).overflowX !== "visible" && part.scrollWidth > part.clientWidth + 1;
            return part.getBoundingClientRect().right > right + 0.5 || cuts;
          })
          .map((part) => `${surface.getAttribute("aria-label")}: ${part.getAttribute("class") ?? part.tagName}`);
      }),
    width,
  );

describe("every surface in the gallery", () => {
  it.each(["mocha", "latte"] as const)(
    "keeps to its width from a narrow stage to an ultrawide one, and to axe, in %s",
    async (mode) => {
      expect(await surfacesIn(mode).count()).toBeGreaterThan(15);
      for (const width of [300, 720, 1200, 2200]) {
        expect(await spills(mode, width), `${width}px`).toEqual([]);
      }
      await surfacesIn(mode).evaluateAll((all) => {
        for (const surface of all) surface.removeAttribute("style");
      });
      await expectNoSeriousAxe(`[data-theme="${mode}"] .gallery-chat:has(> section.kd-surf)`);
    },
    60_000,
  );

  it("makes the cards a loop draws in a grid as tall as their row, and a link's button as tall as a button", async () => {
    const heights = (title: string, parts: string) =>
      surfaceIn("mocha", title)
        .locator(parts)
        .evaluateAll((all) => [...new Set(all.map((el) => el.getBoundingClientRect().height))].length);
    expect(await heights("Every state", ".kd-surf-grid .kd-surf-card")).toBe(1);
    expect(await heights("Open pull requests", ".kd-surf-hstack > .kd-surf-btn-wrap > .kd-button")).toBe(1);
  });

  it.each(["mocha", "latte"] as const)(
    "marks what a revision changed with a word that isn't cut off, in %s",
    async (mode) => {
      const surf = surfaceIn(mode, "What changed");
      await surf.getByRole("button", { name: "Diff", exact: true }).click();
      const marks = await surf.evaluate((el) =>
        [...el.querySelectorAll("[data-diff]")].flatMap((node) => {
          const word = getComputedStyle(node, "::before").content;
          return word === "none" ? [] : [`${node.getAttribute("data-node-id")} ${word}`];
        }),
      );
      expect(marks).toEqual([
        'first "Changed"',
        'back "New"',
        'stages "Changed"',
        'canary "Changed"',
        'watch "New"',
        'command "Changed"',
        'owner "Changed"',
        'owners.hstack-1 "New"',
        'mock "Changed"',
        'top "Changed"',
        'mock-card "New"',
      ]);
      // Code and a mockup clip at their edge, where the word is; a margin Chromium can't read is silently none.
      const room = await surf
        .locator('[data-node-id="command"], [data-node-id="mock"]')
        .evaluateAll((all) => all.map((el) => getComputedStyle(el).getPropertyValue("overflow-clip-margin")));
      expect(room).toEqual(["20px", "20px"]);
      await surf.screenshot({ path: resolve(shots, `surface-changed-${mode}.png`) });
      await surf.getByRole("button", { name: "Current" }).click();
    },
  );
});
