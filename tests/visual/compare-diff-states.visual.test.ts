import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { allocator } from "../../src/renderer/example/diff-data.js";
import { diffPages, dragOver, lineWith, pixel, placeOf } from "./diff-page.js";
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

/** The boards' review, on GitHub. */
const onGitHub: BridgeData = {
  ...allocator,
  inbox: {
    ...{ state: "synced", at: new Date().toISOString(), failures: [], error: null },
    pulls: (allocator.inbox?.state === "synced" ? allocator.inbox.pulls : []).map((pull) => ({
      ...pull,
      ...{ host: "github", organization: "example-labs", project: "example-labs", projectId: "example-labs" },
      ...{ repository: "orchard", repositoryId: "507", url: "https://github.com/example-labs/orchard/pull/2104" },
    })),
  },
};

/** To the top, as the boards are. */
const toTop = (article: Locator) => article.locator("..").evaluate((diffs) => diffs.scrollTo(0, 0));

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
    cursor: { line: "#292a3b", number: "rgb(205, 214, 244)", weight: "600", caret: "rgb(203, 166, 247)" },
    selection: { add: "#545668", ctx: "#584c72", del: "#694c6b", cursor: "#5c5d71" },
    writing: { add: "#545668", del: "#694c6b" },
    commented: { add: "#3f464e", del: "#573b52" },
    uses: { add: "#31433c", del: "#4c3740" },
    split: { del: "#694c6b", ctx: "#584c72", cursor: "#6f5475", rest: "#412a32" },
  },
  latte: {
    hover: { line: "#e6e8ed", name: "#d1c1ed", guide: "#dce0e8", number: "rgb(92, 95, 119)" },
    cursor: { line: "#e3e6ea", number: "rgb(76, 79, 105)", weight: "600", caret: "rgb(135, 55, 237)" },
    selection: { add: "#bfb6e6", ctx: "#cbb2f3", del: "#d6a8e9", cursor: "#b7aee0" },
    writing: { add: "#bfb6e6", del: "#d6a8e9" },
    commented: { add: "#c9cde3", del: "#e5bee7" },
    uses: { add: "#c8dfd0", del: "#e6ced4" },
    split: { del: "#d6a8e9", ctx: "#cbb2f3", cursor: "#cda2e3", rest: "#f2d9dc" },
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

  it("shows the cursor and its line as DX-cursor", async () => {
    const { page, article } = await open(mode);
    await toTop(article);
    const line = lineWith(article, "_log = log;");
    const name = await placeOf(line, "_log");
    await page.mouse.click(name.x, name.y);
    await page.mouse.move(5, 5);
    await page.keyboard.press("End");
    await page.getByText("Ln 15, Col 20").waitFor();
    expect({
      line: await pixel(page, await groundOf(line, -8)),
      ...(await line.locator(".kd-diff-line").evaluate((el) => {
        const [number, field] = [getComputedStyle(el, "::after"), getComputedStyle(el)];
        return { number: number.color, weight: number.fontWeight, caret: field.caretColor };
      })),
    }).toEqual(GROUNDS[mode].cursor);
    // The band lies over the guides too, give or take how a gradient rounds.
    const [guide, wanted] = [await pixel(page, await groundOf(line, 0)), mode === "mocha" ? "#3b3d50" : "#d1d6de"];
    const channels = (colour: string) => [1, 3, 5].map((i) => Number.parseInt(colour.slice(i, i + 2), 16));
    const off = channels(guide).map((v, i) => Math.abs(v - (channels(wanted)[i] ?? 0)));
    expect(Math.max(...off), `${guide}, on the board ${wanted}`).toBeLessThanOrEqual(2);
    // The board's caret: the picture is taken right after a key, while it shows.
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowRight");
    await page.getByText("Ln 15, Col 20").waitFor();
    await compare(page, "DX-cursor", mode);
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
      add: await at(lineWith(article, "CancellationToken ct)")),
      ctx: await at(lineWith(article, "{", "ctx").first()),
      del: await at(lineWith(article, "Chunk(40)")),
      cursor: await at(last),
    }).toEqual(GROUNDS[mode].selection);
    await compare(page, "DX-selection", mode);
    await page.close();
  });

  /** Selects from the middle of a comment to a method's name, over a removed line, and writes a comment on it. */
  const write = async (data: BridgeData = allocator) => {
    const { page, article } = await open(mode, "mac", data);
    await toTop(article);
    const signature = lineWith(article, "AllocateAsync(", "add");
    await placeOf(signature, "AllocateAsync");
    const from = await placeOf(lineWith(article, "RoomFullException"), "RoomFullException");
    const to = await placeOf(signature, "AllocateAsync");
    await dragOver(page, { x: from.left, y: from.y }, { x: to.right, y: to.y });
    await page.keyboard.press("c");
    await page.keyboard.type("Say what happens when every room is full.");
    const grounds = async () => ({
      add: await pixel(page, await groundOf(lineWith(article, "/// </summary>").last(), 40)),
      del: await pixel(page, await groundOf(lineWith(article, "AllocateAsync(", "del"), 40)),
    });
    return { page, article, grounds };
  };

  it("holds the code of a comment being written as DX-writing", async () => {
    const { page, article, grounds } = await write();
    expect(await grounds()).toEqual(GROUNDS[mode].writing);
    // The card starts where the code does.
    const [card, code] = [article.locator(".kd-review-box"), lineWith(article, "_log = log;").locator(".kd-diff-code")];
    expect((await card.boundingBox())?.x).toBeCloseTo((await code.boundingBox())?.x ?? 0, 0);
    await compare(page, "DX-writing", mode);
    await page.close();
  });

  it("shows what goes above the words of a comment on a part of lines on GitHub as GH-part-of-a-line", async () => {
    const { page, article } = await write(onGitHub);
    await article.locator(".kd-review-box").evaluate((box) => box.scrollIntoView({ block: "end" }));
    await compare(page, "GH-part-of-a-line", mode);
    await page.close();
  });

  it("marks the code of a comment at rest as DX-commented", async () => {
    const { page, article, grounds } = await write();
    await page.keyboard.press("Meta+Enter");
    await article.getByText("Say what happens when every room is full.").waitFor();
    expect(await grounds()).toEqual(GROUNDS[mode].commented);
    await compare(page, "DX-commented", mode);
    await page.close();
  });

  it("marks a name's other uses as DX-uses", async () => {
    const { page, article } = await open(mode);
    await toTop(article);
    const name = await placeOf(lineWith(article, "Harvest harvest,"), "harvest");
    await page.mouse.dblclick(name.x, name.y);
    await page.mouse.move(5, 5);
    await page.getByText("7 selected").waitFor();
    const at = async (line: Locator) => {
      const use = await placeOf(line, "harvest");
      return pixel(page, { x: use.left + 2, y: use.top + 2 });
    };
    expect({
      add: await at(lineWith(article, "Splits a harvest")),
      del: await at(lineWith(article, "Chunk(40)")),
    }).toEqual(GROUNDS[mode].uses);
    await compare(page, "DX-uses", mode);
    await page.close();
  });

  it("holds a selection on one side of Split as DX-split", async () => {
    const { page, article } = await open(mode);
    await page.getByRole("button", { name: "Split" }).click();
    const old = (no: number) => article.locator(`.kd-review-row:has(.kd-diff-line[data-old="${no}"]:not([data-new]))`);
    // To where the board stands: line 20 under the class line.
    await old(20).evaluate((row) => {
      const diffs = row.closest(".kd-review-diffs");
      const down = row.getBoundingClientRect().top - (diffs?.getBoundingClientRect().top ?? 0);
      diffs?.scrollBy(0, down - 67);
    });
    const [from, to] = [await placeOf(old(20), "pallets"), await placeOf(old(25), "room")];
    await dragOver(page, { x: from.left, y: from.y }, { x: to.right, y: to.y });
    await page.getByText("old line 25, Col 21 · 182 selected").waitFor();
    expect({
      del: await pixel(page, { x: from.left + 1, y: from.top + 1 }),
      ctx: await pixel(page, await groundOf(old(24), 16)),
      cursor: await pixel(page, await groundOf(old(25), 16)),
      rest: await pixel(page, await groundOf(old(25), -8)),
    }).toEqual(GROUNDS[mode].split);
    await compare(page, "DX-split", mode);
    await page.close();
  });
});
