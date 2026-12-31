import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import type { Browser, Locator, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { keepOnly } from "./gallery-parts.js";
import { launch } from "./pages.js";

/** The cards and layout of a surface in the built gallery (`npm run gallery`): what stacks, what wraps, what has a ground. */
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

async function surfaceIn(mode: "mocha" | "latte", title: string): Promise<{ locator: Locator; selector: string }> {
  const selector = `[data-theme="${mode}"] section.kd-surf[aria-label="${title}"]`;
  await keepOnly(page, selector);
  return { locator: page.locator(selector), selector };
}

beforeAll(async () => {
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4331, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("vite preview printed no local URL");
  browser = await launch();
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

/** Draws the sample at a width, so that what follows a stage's width can be measured. */
async function cardsAt(mode: "mocha" | "latte", width: number): Promise<{ surf: Locator; selector: string }> {
  const { locator: surf, selector } = await surfaceIn(mode, "Cards and layout");
  await surf.evaluate((el, w) => Object.assign(el.style, { boxSizing: "border-box", width: `${w}px` }), width);
  return { surf, selector };
}

/** Whether a layout's second part stands beside its first, or under it. */
const secondPart = (layout: Locator) =>
  layout.first().evaluate((el) => {
    const [first, second] = [...el.children].map((part) => part.getBoundingClientRect());
    if (!first || !second) throw new Error("the layout has no two parts");
    return second.top >= first.bottom ? "under" : second.left >= first.right ? "beside" : "over";
  });

describe.each(["mocha", "latte"] as const)("cards and layout in %s", (mode) => {
  it("stacks a split and a grid on a narrow stage, and stands their parts side by side on a wide one", async () => {
    for (const [width, split, grid] of [
      [300, "under", "under"],
      [550, "under", "beside"],
      [640, "beside", "beside"],
    ] as const) {
      const { surf } = await cardsAt(mode, width);
      expect([width, await secondPart(surf.locator(".kd-surf-split"))]).toEqual([width, split]);
      expect([width, await secondPart(surf.locator(".kd-surf-grid"))]).toEqual([width, grid]);
    }
  });

  it("gives a stack that holds a table its share of a row, not its heading's width", async () => {
    const { surf } = await cardsAt(mode, 1000);
    const [open, done] = await surf
      .locator(".kd-surf-vstack > .kd-surf-table-wrap")
      .evaluateAll((all) => all.map((table) => table.getBoundingClientRect().toJSON()));
    expect(open.width).toBeGreaterThan(400);
    expect(done.width).toBeGreaterThan(400);
    // They start in line, however tall each is.
    expect(done.top).toBe(open.top);
  });

  it("gives a stack that holds a grid, a disclosure or a mockup its share of a row too", async () => {
    const { surf } = await cardsAt(mode, 1000);
    const row = surf.locator(".kd-surf-hstack:has(> .kd-surf-vstack)");
    for (const held of [".kd-surf-grid", ".kd-surf-disclosure-wrap", ".kd-surf-frame"]) {
      const width = await row.evaluate((el, selector) => {
        const part = el.ownerDocument.querySelector(selector);
        const copy = el.cloneNode(true) as typeof el;
        const stack = copy.firstElementChild;
        if (!part || !stack) throw new Error(`the sample has no ${selector}`);
        stack.replaceChildren(part.cloneNode(true));
        el.after(copy);
        const { width } = stack.getBoundingClientRect();
        copy.remove();
        return width;
      }, held);
      expect([held, width > 400]).toEqual([held, true]);
    }
  });

  it("keeps everything inside a 300px stage, and wraps a row of buttons", async () => {
    const { surf, selector } = await cardsAt(mode, 300);
    const past = await surf.evaluate((el) => {
      const { right } = el.getBoundingClientRect();
      return [...el.querySelectorAll("*")]
        .filter((p) => p.getBoundingClientRect().right > right)
        .map((p) => p.className);
    });
    expect(past).toEqual([]);
    const tops = await surf
      .locator(".kd-surf-body > .kd-surf-hstack:not(:has(.kd-surf-vstack)) > *")
      .evaluateAll((all) => all.map((button) => button.getBoundingClientRect().top));
    expect(new Set(tops).size).toBeGreaterThan(1);
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-cards-narrow-${mode}.png`) });
  });

  it("gives a card in a card no second ground, and a mockup's bar its app's look", async () => {
    const { surf, selector } = await cardsAt(mode, 640);
    const look = (part: Locator) =>
      part.first().evaluate((el) => {
        const { backgroundColor, borderBottomColor, borderRadius } = getComputedStyle(el);
        const clear = "rgba(0, 0, 0, 0)";
        return { ground: backgroundColor !== clear, edge: borderBottomColor !== clear, radius: borderRadius };
      });
    expect(await look(surf.locator(".kd-surf-card"))).toEqual({ ground: true, edge: false, radius: "10px" });
    expect(await look(surf.locator(".kd-surf-card .kd-surf-card"))).toMatchObject({ ground: false, radius: "0px" });
    expect(await look(surf.locator(".kd-surf-body > .kd-surf-bar"))).toEqual({
      ground: true,
      edge: false,
      radius: "10px",
    });
    expect(await look(surf.locator(".kd-surf-frame .kd-surf-bar"))).toEqual({
      ground: true,
      edge: true,
      radius: "0px",
    });
    // A summary's own fill while pointed at is where its title is hardest to read.
    await surf.locator("summary").first().hover();
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-cards-${mode}.png`) });
  });
});
