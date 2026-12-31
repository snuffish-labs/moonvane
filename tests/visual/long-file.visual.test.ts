import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { allocator } from "../../src/renderer/example/diff-data.js";
import { builtPages } from "./diff-page.js";

/** A long file leaves the lines far from the view out of the page's layout too, as `long-review` has it for many files. */
const openWindow = builtPages(4216);

const WORDS =
  "public async Task<Room> pallet-lift => await rooms.Where(room shelf harvest cancel, token) return null".split(" ");
/** Lines of code of many lengths, the same each time: about one in four wraps. */
const text = (i: number) =>
  "\t".repeat(i % 3) +
  Array.from({ length: 2 + ((i * 7) % 23) }, (_, w) => WORDS[(i * 5 + w * 3) % WORDS.length]).join(" ");

/** An added file with a change of each of these many lines. */
const fileOf = (...sizes: number[]) => ({
  ...{ path: "src/Orchard.Api/Seed.cs", status: "added" as const, binary: false, blob: "seed" },
  ...{ added: sizes.reduce((n, size) => n + size, 0), removed: 0 },
  hunks: sizes.map((size, h) => ({
    ...{ oldStart: 0, oldLines: 0, newStart: h * 1000 + 1, newLines: size, section: "" },
    lines: Array.from({ length: size }, (_, i) => ({ kind: "add" as const, new: h * 1000 + 1 + i, text: text(i) })),
  })),
});

/** Opens a review of `file` alone and shows its lines, which wait for Show. */
async function openLong(file: ReturnType<typeof fileOf>, threads: BridgeData["threads"] = []): Promise<Page> {
  const page = await openWindow("mocha", "mac", { ...allocator, pullDiffs: [file], threads });
  await page.keyboard.press("Meta+Shift+p");
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("tab", { name: /^Files/ }).click();
  // With comments its lines are there from the start.
  if (threads.length === 0) await page.getByRole("button", { name: "Show", exact: true }).click();
  await page.locator(".kd-review-row").first().waitFor();
  return page;
}

/** The lines the browser lays out. */
const laidOut = (page: Page) =>
  page
    .locator(".kd-review-row .kd-diff-code")
    .evaluateAll((all) => all.filter((code) => code.checkVisibility({ contentVisibilityAuto: true })).length);

/** How far a long file's height, as a share, and its width are from those with every line laid out. */
const offBy = (page: Page) =>
  page.locator(".kd-review-file").evaluate((file: HTMLElement) => {
    const now = () => [file.offsetHeight, file.querySelector(".kd-review-lines")?.scrollWidth ?? 0] as const;
    const [height, width] = now();
    delete file.dataset.long;
    const [whole, wide] = now();
    file.dataset.long = "";
    return { height: Math.abs(height - whole) / whole, width: Math.abs(width - wide) };
  });
describe("A review of one long file", () => {
  it("lays out only the lines near the view of a file of 2,000 once it shows, and holds room for the rest", async () => {
    const page = await openLong(fileOf(100, 1900));
    const kept = () => laidOut(page);
    for (const look of ["Wrap", "Wrap", "Split"]) {
      await expect.poll(kept, { timeout: 5000 }).toBeLessThan(500);
      const off = await offBy(page);
      expect(off.height).toBeLessThan(0.005);
      expect(off.width).toBeLessThanOrEqual(1);
      await page
        .getByRole("button", { name: new RegExp(`^${look}`) })
        .first()
        .click();
    }
    await expect.poll(kept, { timeout: 5000 }).toBeLessThan(500);
    expect((await offBy(page)).height).toBeLessThan(0.005);
    expect(await page.locator(".kd-review-row").count()).toBe(2000);
  });

  it("holds the right room for a long file's lines drawn anew: unfolded, or while the review was hidden", async () => {
    const page = await openLong(fileOf(2000));
    const kept = () => laidOut(page);
    // Folded and unfolded, it has its lines anew.
    const viewed = page.getByRole("checkbox", { name: /Viewed/ }).first();
    await viewed.click();
    await expect.poll(() => page.locator(".kd-review-row").count()).toBe(0);
    await viewed.click();
    await page.locator(".kd-review-row").first().waitFor();
    expect((await offBy(page)).height).toBeLessThan(0.005);
    // Drawn anew while the review was hidden, when no line has a width to count by.
    const display = (value: string) =>
      page.locator(".kd-review-diffs").evaluate((pane: HTMLElement, to) => {
        pane.style.display = to;
      }, value);
    const press = (name: string) =>
      page
        .getByRole("button", { name, includeHidden: true })
        .first()
        .evaluate((b: HTMLElement) => b.click());
    await display("none");
    await press("Split");
    await display("");
    await expect.poll(kept, { timeout: 5000 }).toBeLessThan(500);
    expect((await offBy(page)).height).toBeLessThan(0.005);
  });

  it("holds the right room in a long file with a comment, whose lines don't wait for Show", async () => {
    const published = "2026-12-16T10:00:00Z";
    const thread = {
      ...{
        id: 5,
        status: "active" as const,
        path: "src/Orchard.Api/Seed.cs",
        line: 3,
        removed: false,
        iteration: null,
      },
      comments: [{ id: 1, author: "Anna Lind", text: "Why here?", published }],
    };
    const page = await openLong(fileOf(1500), [thread]);
    await expect.poll(() => laidOut(page), { timeout: 5000 }).toBeLessThan(500);
    expect((await offBy(page)).height).toBeLessThan(0.005);
  });

  it("holds the right room in zen mode, which hides the change the file starts with", async () => {
    const page = await openLong(fileOf(20, 1100));
    await page.locator(".kd-review-row .kd-diff-code").first().click();
    await page.keyboard.press("Shift+Z");
    await page.locator(".kd-review-hunk[hidden]").first().waitFor({ state: "attached" });
    await page.keyboard.press("j");
    await page.locator('.kd-review-row[data-at="1001"]').waitFor();
    expect(await page.locator('.kd-review-row[data-at="1"]').isVisible()).toBe(false);
    await expect.poll(async () => (await offBy(page)).height, { timeout: 5000 }).toBeLessThan(0.005);
  });
});
