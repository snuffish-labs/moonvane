import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import type { Browser, Locator, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { keepOnly } from "./gallery-parts.js";
import { launch } from "./pages.js";

/** Folder listings of a surface in the built gallery (`npm run gallery`): how notes line up and wrap, and comments by key. */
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
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4334, strictPort: false } });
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

describe.each(["mocha", "latte"] as const)("folder trees in %s", (mode) => {
  const at = async (width: number) => {
    const { locator: surf, selector } = await surfaceIn(mode, "Folder trees");
    await surf.evaluate((el, w) => Object.assign(el.style, { boxSizing: "border-box", width: `${w}px` }), width);
    return { surf, selector };
  };
  const lefts = (notes: Locator) => notes.evaluateAll((all) => all.map((n) => n.getBoundingClientRect().left));

  it("lines the notes up in one column, however deep their names are", async () => {
    const { surf, selector } = await at(1000);
    const notes = await lefts(surf.locator(".kd-surf-tree-block").first().locator(".kd-surf-tree-note"));
    expect(notes).toHaveLength(5);
    expect(new Set(notes).size).toBe(1);
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-trees-${mode}.png`) });
  });

  it("puts a note under its name in a 300px stage, and keeps everything inside", async () => {
    const { surf, selector } = await at(300);
    const past = await surf.evaluate((el) => {
      const { right } = el.getBoundingClientRect();
      return [...el.querySelectorAll("*")]
        .filter((p) => p.getBoundingClientRect().right > right || p.scrollWidth > p.clientWidth + 1)
        .filter((p) => p.closest(".kd-surf-tree-block") && getComputedStyle(p).display !== "inline")
        .map((p) => p.className);
    });
    expect(past).toEqual([]);
    const row = surf.locator(".kd-surf-tree-row", { hasText: "check.yml" });
    const name = await row.locator(".kd-surf-tree-name").boundingBox();
    const note = await row.locator(".kd-surf-tree-note").boundingBox();
    if (!name || !note) throw new Error("the row isn't drawn");
    expect(note.y).toBeGreaterThanOrEqual(name.y + name.height);
    expect(note.height).toBeGreaterThan(name.height * 2);
    await expectNoSeriousAxe(selector);
  });

  it("says what happens to a file beside its name, on one line also in a 300px stage", async () => {
    const { surf } = await at(300);
    const row = surf.locator(".kd-surf-tree-row", { hasText: "quit.ts" });
    const name = await row.locator(".kd-surf-tree-name").boundingBox();
    const mark = await row.getByText("Moved").boundingBox();
    const word = await row.getByText("quit.ts").boundingBox();
    if (!name || !mark || !word) throw new Error("the row isn't drawn");
    expect(mark.x).toBeGreaterThanOrEqual(word.x + word.width);
    expect(name.height).toBeLessThan(mark.height * 1.5);
  });

  it("comments on a line with the keyboard alone", async () => {
    const { surf, selector } = await at(600);
    const comment = surf.getByRole("button", { name: "Comment", exact: true });
    await comment.press("Enter");
    const line = surf.locator(".kd-surf-tree-block").first().getByRole("button", { name: "Comment on line 2" });
    await line.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    const note = surf.getByLabel("Comment note for plan:3");
    await note.fill("Split this");
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-trees-comment-${mode}.png`) });
  });
});
