import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { allocator } from "../../src/renderer/example/diff-data.js";
import { diffPages, highlighted, lineWith, placeOf } from "./diff-page.js";

/** The other uses of the name the cursor is on (DX7), in a real browser over the real view. */
const open = diffPages(4192);

/** Puts the cursor in the middle of a word, by a click. */
async function clickOn(page: Page, line: Locator, word: string) {
  const at = await placeOf(line, word);
  await page.mouse.click(at.x, at.y);
}
const uses = (page: Page) => expect.poll(() => highlighted(page, "kd-name-uses"));
const times = (name: string, n: number) => Array.from({ length: n }, () => name);

describe("the uses of the name at the cursor", () => {
  it("marks each of them, a comment's too, and lets them go once the cursor is off the name", async () => {
    const { page, article } = await open("mocha");
    await clickOn(page, lineWith(article, "Harvest harvest,"), "harvest");
    // On both sides of the change, and not the type `Harvest`.
    await uses(page).toEqual(times("harvest", 7));
    await clickOn(page, lineWith(article, "Harvest harvest,"), "Harvest");
    await uses(page).toEqual(times("Harvest", 2));
    // To the line's start, before its indentation.
    await page.keyboard.press("Home");
    await uses(page).toEqual([]);
    await clickOn(page, lineWith(article, "Harvest harvest,"), "harvest");
    await uses(page).toEqual(times("harvest", 7));
    // Out of the code altogether.
    await page.getByRole("textbox", { name: /^Lines of/ }).evaluate((field: HTMLElement) => field.blur());
    await uses(page).toEqual([]);
    await page.close();
  });

  it("marks whole words alone, and nothing for a keyword, a short name or more than a name", async () => {
    const { page, article } = await open("mocha");
    const line = lineWith(article, "ColdestWithSpaceAsync(pallet.Length, ct)", "add");
    // `pallet` is in `pallets` and in `MaxCratesPerPallet` too.
    await clickOn(page, line, "pallet");
    const found = (await article.locator(".kd-diff-code").allTextContents()).join("\n").match(/\bpallet\b/g) ?? [];
    expect(found.length).toBeGreaterThan(2);
    await uses(page).toEqual(found);
    await clickOn(page, line, "ct");
    await uses(page).toEqual([]);
    await clickOn(page, line, "pallet");
    await uses(page).toEqual(found);
    await clickOn(page, line, "var");
    await uses(page).toEqual([]);
    // A name selected counts as the cursor on it; a name and what follows doesn't.
    const name = await placeOf(line, "pallet");
    await page.mouse.dblclick(name.x, name.y);
    await uses(page).toEqual(found);
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await uses(page).toEqual([]);
    await page.close();
  });

  it("marks nothing for the object the code is in, which is drawn as a name", async () => {
    const pullDiffs = (allocator.pullDiffs ?? []).map((f) => ({
      ...f,
      hunks: f.hunks.map((h) => ({
        ...h,
        lines: h.lines.map((l) => ({ ...l, text: l.text.replace("_log", "this") })),
      })),
    }));
    const { page, article } = await open("mocha", "mac", { ...allocator, pullDiffs });
    await clickOn(page, lineWith(article, "this = log;"), "log");
    await uses(page).toEqual([]);
    await clickOn(page, lineWith(article, "Harvest harvest,"), "harvest");
    await uses(page).toEqual(times("harvest", 7));
    await clickOn(page, lineWith(article, "this.LogWarning"), "this");
    await uses(page).toEqual([]);
    await page.close();
  });

  it("marks them in the cursor's own file, and in lines drawn while it is there", async () => {
    const [file] = allocator.pullDiffs ?? [];
    if (!file) throw new Error("The review has no file");
    const second = { ...file, path: "src/Orchard.Api/Harvest/PalletAllocator.cs" };
    const { page, article } = await open("mocha", "mac", { ...allocator, pullDiffs: [file, second] });
    await clickOn(page, lineWith(article, "Harvest harvest,"), "harvest");
    await uses(page).toEqual(times("harvest", 7));
    const other = page.getByRole("article", { name: second.path });
    await clickOn(page, lineWith(other, "Harvest harvest,"), "harvest");
    await uses(page).toEqual(times("harvest", 7));
    const inOther = () =>
      other.evaluate((el) =>
        [...(CSS.highlights.get("kd-name-uses") ?? [])].every((r) => el.contains((r as Range).startContainer)),
      );
    expect(await inOther()).toBe(true);
    // The browser updates every live range at each change to the page: with a thousand uses that froze zen mode.
    expect(
      await page.evaluate(() => [...(CSS.highlights.get("kd-name-uses") ?? [])].every((r) => r instanceof StaticRange)),
    ).toBe(true);
    // A line that comes while the cursor stays, as one does when a gap opens.
    await other
      .locator(".kd-review-row")
      .last()
      .evaluate((row) => row.after(row.cloneNode(true)));
    await other
      .locator(".kd-diff-code")
      .last()
      .evaluate((code) => code.replaceChildren("harvest"));
    await uses(page).toEqual(times("harvest", 8));
    await page.close();
  });
});
