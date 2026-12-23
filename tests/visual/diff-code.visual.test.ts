import { describe, expect, it } from "vitest";
import { diffPages, dragOver, highlighted, lineWith, placeOf } from "./diff-page.js";

/** How a review's code answers the pointer and the keys, in a real browser over the real view (DX4). */
const open = diffPages(4189);

describe("selecting code", () => {
  it("selects and copies the code alone, past a draft comment and a suggestion", async () => {
    const { page, article } = await open("mocha");
    const from = await placeOf(lineWith(article, "ColdestWithSpaceAsync(pallet.Length, ct)", "add"), "room");
    const to = await placeOf(lineWith(article, "if (room is null)"), "null");
    await dragOver(page, { x: from.left, y: from.y }, { x: to.right, y: to.y });
    await page.keyboard.press("Control+c");
    const copied = "room = await _rooms.ColdestWithSpaceAsync(pallet.Length, ct);\n            if (room is null";
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(copied);
    // The browser leaves the rest out itself, so nothing else is drawn as selected either.
    expect(await page.evaluate(() => getSelection()?.toString())).not.toMatch(/Does the token|38|draft/);
    await page.close();
  });

  it("copies an empty line as one, and a comment's own words when they are what is selected", async () => {
    const { page, article } = await open("mocha");
    const from = await placeOf(lineWith(article, "FruitKind.Plum"), "Plum");
    const to = await placeOf(lineWith(article, "Splits a harvest"), "Splits");
    await dragOver(page, { x: from.left, y: from.y }, { x: to.left, y: to.y });
    await page.keyboard.press("Control+c");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Plum];\n\n    /// <summary>\n    /// ");
    const words = article.getByText("Does the token reach");
    await words.scrollIntoViewIfNeeded();
    await words.click({ clickCount: 3 });
    await page.keyboard.press("Control+c");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("Does the token reach the registry's");
    await page.close();
  });
});

describe("the pointer on code", () => {
  it("marks the name it is on, and nothing on a keyword, a comment or while a selection is dragged", async () => {
    const { page, article } = await open("mocha");
    const point = async (text: string, word: string) => {
      const { x, y } = await placeOf(lineWith(article, text), word);
      // Bringing the line into sight scrolls, which a frame later takes the mark off: that comes first.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await page.mouse.move(x, y);
      return highlighted(page, "kd-hovered-name");
    };
    expect(await point("_log = log;", "_log")).toEqual(["_log"]);
    expect(await point("private static readonly", "static")).toEqual([]);
    expect(await point("private static readonly", "SoftFruit")).toEqual(["SoftFruit"]);
    // The line's band is a stronger ground, so its code takes a step there: subtext0 for Mocha's punctuation.
    const bracket = lineWith(article, "private static readonly").locator('.kd-code[data-kind="punct"]').first();
    expect(await bracket.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(166, 173, 200)");
    expect(await point("Splits a harvest", "Splits")).toEqual([]);
    expect(await point("/// <summary>", "summary")).toEqual([]);
    expect(await point("_log = log;", "_log")).toEqual(["_log"]);
    await page.mouse.down();
    await page.mouse.move(700, 400);
    expect(await highlighted(page, "kd-hovered-name")).toEqual([]);
    await page.mouse.up();
    // Off the code, and once the lines scroll away under it, no name is marked.
    await point("_log = log;", "_log");
    await page.mouse.wheel(0, 60);
    await expect.poll(() => highlighted(page, "kd-hovered-name")).toEqual([]);
    await page.close();
  });
});
