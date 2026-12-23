import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { diffPages, dragOver, lineWith, placeOf } from "./diff-page.js";
import { sideBySide } from "./side-by-side.js";

/**
 * The diff's states beside their boards, part of `npm run compare`: what the DX-diff board can't show, since it has no
 * pointer, selection or cursor. Each is the boards' own review at 1440×900 in Mocha and Latte.
 */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
const open = diffPages(4190);

async function compare(page: Page, name: string, mode: string) {
  mkdirSync(resolve(out, "build"), { recursive: true });
  const build = await page.screenshot({ path: resolve(out, "build", `${name}-${mode}.png`), caret: "initial" });
  const board = readFileSync(resolve(boards, `${name}-${mode}.png`));
  await sideBySide(page, `${name}, ${mode}`, board, build, resolve(out, `${name}-${mode}.png`));
}

/** To the top, as the boards are. */
const toTop = (article: Locator) => article.locator("..").evaluate((diffs) => diffs.scrollTo(0, 0));

/** The colour of the pixel at a place in the window, as the eye gets it: grounds, bands and marks drawn over each other. */
async function pixel(page: Page, at: { x: number; y: number }): Promise<string> {
  const shot = await page.screenshot({ clip: { x: Math.floor(at.x), y: Math.floor(at.y), width: 1, height: 1 } });
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = new OffscreenCanvas(1, 1).getContext("2d");
    canvas?.drawImage(image, 0, 0);
    return `#${[...(canvas?.getImageData(0, 0, 1, 1).data ?? [])]
      .slice(0, 3)
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")}`;
  }, shot.toString("base64"));
}

/** A place `x` along a line's code and near its top, clear of the letters: what stands there is ground alone. */
async function groundOf(line: Locator, x: number) {
  const box = await line.first().locator(".kd-diff-code").boundingBox();
  if (!box) throw new Error("The line isn't shown");
  // A ground's edge is drawn on the nearest whole pixel.
  return { x: Math.round(box.x) + (x < 0 ? box.width + x : x), y: box.y + 2 };
}

/** The boards' own pixels. */
const GROUNDS = {
  mocha: {
    hover: { line: "#262737", name: "#4a4260", guide: "#313244", number: "rgb(186, 194, 222)" },
    selection: { add: "#545668", ctx: "#584c72", del: "#694c6b" },
  },
  latte: {
    hover: { line: "#e6e8ed", name: "#d1c1ed", guide: "#dce0e8", number: "rgb(92, 95, 119)" },
    selection: { add: "#bfb6e6", ctx: "#cbb2f3", del: "#d6a8e9" },
  },
};

describe.each(["mocha", "latte"] as const)("the diff's states beside their boards in %s", (mode) => {
  it("answers the pointer as DX-hover", async () => {
    const { page, article } = await open(mode);
    await toTop(article);
    const line = lineWith(article, "_log = log;");
    const name = await placeOf(line, "_log");
    await page.mouse.move(name.x, name.y);
    const number = line.locator(".kd-diff-line");
    expect({
      line: await pixel(page, await groundOf(line, -8)),
      name: await pixel(page, { x: name.left + 1, y: name.top + 1 }),
      guide: await pixel(page, await groundOf(lineWith(article, "}").first(), 0)),
      number: await number.evaluate((el) => getComputedStyle(el, "::after").color),
    }).toEqual(GROUNDS[mode].hover);
    await compare(page, "DX-hover", mode);
    await page.close();
  });

  it("holds a selection as DX-selection", async () => {
    const { page, article } = await open(mode);
    await toTop(article);
    const last = lineWith(article, "Chunk(MaxCratesPerPallet)");
    // Bringing the last line into sight can move the first.
    await placeOf(last, "pallets");
    const from = await placeOf(lineWith(article, "Harvest harvest,"), "Harvest");
    const to = await placeOf(last, "pallets");
    await dragOver(page, { x: from.left, y: from.y }, { x: to.right, y: to.y });
    // Between two guides, where the lines are indented.
    const at = async (line: Locator) => pixel(page, await groundOf(line, 16));
    expect({
      add: await at(last),
      ctx: await at(lineWith(article, "{", "ctx").first()),
      del: await at(lineWith(article, "Chunk(40)")),
    }).toEqual(GROUNDS[mode].selection);
    await compare(page, "DX-selection", mode);
    await page.close();
  });
});
