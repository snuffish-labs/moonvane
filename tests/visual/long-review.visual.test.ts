import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { allocator } from "../../src/renderer/example/diff-data.js";
import { builtPages } from "./diff-page.js";

/**
 * A review of many files leaves the lines far from the view out of the page's layout (#2123), so it opens quickly, and
 * counts how they wrap, so its scrollbar is where it will be once they are drawn.
 */
const openWindow = builtPages(4215);

const WORDS =
  "public async Task<Room> pallet-lift => await rooms.Where(room shelf harvest cancel, token) return null".split(" ");
/** Lines of code of many lengths, the same each time: about one in four wraps. */
const text = (i: number) =>
  "\t".repeat(i % 3) +
  Array.from({ length: 2 + ((i * 7) % 23) }, (_, w) => WORDS[(i * 5 + w * 3) % WORDS.length]).join(" ");

const files = Array.from({ length: 40 }, (_, f) => ({
  path: `src/Orchard.Api/Storage/File${String(f).padStart(2, "0")}.cs`,
  status: "modified" as const,
  binary: false,
  added: 200,
  removed: 100,
  blob: `blob-${f}`,
  hunks: [
    {
      oldStart: 1,
      oldLines: 100,
      newStart: 1,
      newLines: 200,
      section: "",
      lines: [
        ...Array.from({ length: 100 }, (_, i) => ({ kind: "del" as const, old: i + 1, text: text(f + i) })),
        ...Array.from({ length: 200 }, (_, i) => ({ kind: "add" as const, new: i + 1, text: text(f + i * 2) })),
      ],
    },
  ],
}));

const data: BridgeData = { ...allocator, pullDiffs: files };

/** What `act` has the browser style, in elements. */
async function styled(page: Page, act: () => Promise<unknown>): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  let count = 0;
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const { name, args } of value as unknown as { name: string; args: { elementCount?: number } }[])
      if (name === "UpdateLayoutTree") count += args.elementCount ?? 0;
  });
  const done = new Promise<unknown>((resolve) => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.start", { categories: "devtools.timeline" });
  await act();
  await cdp.send("Tracing.end");
  await done;
  await cdp.detach();
  return count;
}

const height = (page: Page) => page.locator(".kd-review-diffs").evaluate((pane) => pane.scrollHeight);

/** Goes past every file, or past each file `which` picks, so they are drawn. */
const draw = (page: Page, which = ".kd-review-file") =>
  page.locator(".kd-review-diffs").evaluate(async (pane, which) => {
    for (const file of pane.querySelectorAll(which)) {
      file.scrollIntoView();
      while (file.querySelector(".kd-review-rows-later")) await new Promise((r) => requestAnimationFrame(r));
    }
  }, which);

/** One file in five: drawing all 12,000 lines takes a slow runner most of a test's minute (#2645). */
const SOME = ".kd-review-file:nth-child(5n)";

const heightOfSome = (page: Page) =>
  page.locator(SOME).evaluateAll((all) => all.reduce((n, file) => n + file.getBoundingClientRect().height, 0));

describe("A review of 40 files and 12,000 lines", () => {
  it.each(["Unified", "Split"])(
    "opens without laying out each line, and keeps its height as they are drawn: %s",
    async (look) => {
      const page = await openWindow("mocha", "mac", data);
      await page.keyboard.press("Meta+Shift+p");
      await page.getByRole("button", { name: "Start review" }).click();
      await page.getByRole("tab", { name: /^Files/ }).waitFor();
      const count = await styled(page, async () => {
        await page.getByRole("tab", { name: /^Files/ }).click();
        await page.locator(".kd-review-diffs .kd-code").first().waitFor();
      });
      await page.getByRole("button", { name: look, exact: true }).click();
      expect(await page.locator(".kd-review-rows-later").count()).toBeGreaterThan(30);
      // A row for each line alone is far lower.
      expect(await height(page)).toBeGreaterThan(1.15 * 20 * (look === "Split" ? 200 : 300) * files.length);
      const before = await heightOfSome(page);
      await draw(page, SOME);
      const after = await heightOfSome(page);
      expect(Math.abs(after - before) / after).toBeLessThan(0.005);
      // Its stand-in lines alone are over 20,000 elements.
      expect(count).toBeLessThan(12_000);
    },
  );

  /** How far each file that wasn't near yet is from the height it has with everything in it laid out, in pixels. */
  const roomsOff = (page: Page) =>
    page.locator(".kd-review-file[data-room]").evaluateAll((all) =>
      all.map((file) => {
        const held = file.getBoundingClientRect().height;
        file.removeAttribute("data-room");
        const whole = file.getBoundingClientRect().height;
        file.setAttribute("data-room", "");
        return held - whole;
      }),
    );

  it.each(["Unified", "Unwrapped", "Split"])(
    "leaves a file that wasn't near yet out whole, and holds its room to the pixel: %s",
    async (look) => {
      const line = (n: number) => ({ kind: "add" as const, new: n, text: `const at${n} = ${n};` });
      // Gaps between its hunks, and line numbers of five digits, which take a wider gutter.
      const gapped = files.slice(0, 12).map((f, i) => ({
        ...{ ...f, blob: `gapped-${i}`, added: 30, removed: 0 },
        hunks: [5, 400, 12_000].map((from) => ({
          ...{ oldStart: from, oldLines: 0, newStart: from, newLines: 10, section: "" },
          lines: Array.from({ length: 10 }, (_, n) => line(from + n)),
        })),
      }));
      const wide = { ...line(409), text: "x ".repeat(300) };
      const last = gapped.at(-1)?.hunks[1];
      last?.lines.splice(9, 1, wide);
      const page = await openWindow("mocha", "mac", { ...data, pullDiffs: gapped });
      await page.keyboard.press("Meta+Shift+p");
      await page.getByRole("button", { name: "Start review" }).click();
      await page.getByRole("tab", { name: /^Files/ }).click();
      await page.locator(".kd-review-diffs .kd-code").first().waitFor();
      if (look === "Split") await page.getByRole("button", { name: "Split", exact: true }).click();
      if (look === "Unwrapped")
        for (const wrap of await page.getByRole("button", { name: /^Wrap/ }).all())
          await wrap.evaluate((b: HTMLElement) => b.click());
      await expect
        .poll(() => page.locator(".kd-review-file[data-room] .kd-review-hunk-head").count())
        .toBeGreaterThan(3);
      const off = await roomsOff(page);
      // Unwrapped, the last file scrolls sideways, and the browser hides scrollbars here: in the app one takes these 8.
      if (look === "Unwrapped") expect(off.pop()).toBe(8);
      expect(off.length).toBeGreaterThan(1);
      expect(off.filter((by) => Math.abs(by) >= 1)).toEqual([]);
      // Its header isn't laid out either.
      const heads = await page
        .locator(".kd-review-file[data-room] .kd-review-file-head")
        .evaluateAll((all) => all.filter((head) => head.checkVisibility({ contentVisibilityAuto: true })).length);
      expect(heads).toBeLessThan(off.length);
      // What a right-click menu sets on its lines isn't theirs too, which would have them all styled again.
      const held = await page
        .locator(".kd-review-row")
        .first()
        .evaluate((row) => getComputedStyle(row).getPropertyValue("--hold-delay"));
      expect(held).toBe("");
    },
  );

  it("has the bold code's font before the first review opens", async () => {
    const page = await openWindow("mocha", "mac", data);
    const loaded = () =>
      page.evaluate(
        () =>
          [...document.fonts].filter(
            (f) => f.family.includes("JetBrains Mono") && f.weight === "600" && f.status === "loaded",
          ).length,
      );
    await expect.poll(loaded).toBeGreaterThan(0);
  });

  it("knows how far a file scrolls sideways without wrap, and counts again when the code grows", async () => {
    const page = await openWindow("mocha", "mac", data);
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
    await page.locator(".kd-review-diffs .kd-code").first().waitFor();
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--code-size", "16px");
      document.documentElement.style.setProperty("--diff-row", "24px");
    });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const before = await heightOfSome(page);
    const last = page.locator(".kd-review-file").last();
    const wide = () => last.locator(".kd-review-lines").evaluate((lines) => lines.scrollWidth);
    // As its W does.
    await last.getByRole("button", { name: /^Wrap/ }).evaluate((wrap: HTMLElement) => wrap.click());
    // Only the file scrolls sideways, not the diffs.
    expect(await page.locator(".kd-review-diffs").evaluate((pane) => pane.scrollWidth - pane.clientWidth)).toBe(0);
    const undrawn = await wide();
    expect(await last.locator(".kd-review-rows-later").count()).toBe(1);
    await last.getByRole("button", { name: /^Wrap/ }).evaluate((wrap: HTMLElement) => wrap.click());
    await draw(page, SOME);
    const after = await heightOfSome(page);
    expect(Math.abs(after - before) / after).toBeLessThan(0.005);
    await last.getByRole("button", { name: /^Wrap/ }).evaluate((wrap: HTMLElement) => wrap.click());
    expect(Math.abs((await wide()) - undrawn)).toBeLessThan(10);
  });

  it("leaves out files you have been past, holds their room, and has them again as you go back", async () => {
    const page = await openWindow("mocha", "mac", { ...data, pullDiffs: files.slice(0, 12) });
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
    await page.locator(".kd-review-diffs .kd-code").first().waitFor();
    await draw(page);
    const frames = () =>
      page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r)))));
    const kept = () =>
      page
        .locator(".kd-review-row")
        .evaluateAll((rows) => rows.filter((row) => row.checkVisibility({ contentVisibilityAuto: true })).length);
    /** The diffs' height as it is, and with every file laid out. */
    const heights = () =>
      page.locator(".kd-review-diffs").evaluate((pane) => {
        const far = [...pane.querySelectorAll<HTMLElement>("[data-far]")];
        const now = pane.scrollHeight;
        for (const file of far) delete file.dataset.far;
        const whole = pane.scrollHeight;
        for (const file of far) file.dataset.far = "";
        return { now, whole };
      });
    await frames();
    expect(await page.locator(".kd-review-row").count()).toBe(3600);
    await expect.poll(kept, { timeout: 5000 }).toBeLessThan(1500);
    let { now, whole } = await heights();
    expect(Math.abs(now - whole)).toBeLessThanOrEqual(1);
    // Narrower, more lines wrap.
    await page.setViewportSize({ width: 1100, height: 900 });
    await frames();
    await frames();
    await expect.poll(kept, { timeout: 5000 }).toBeLessThan(1500);
    const wide = whole;
    ({ now, whole } = await heights());
    expect(whole).toBeGreaterThan(wide);
    expect(Math.abs(now - whole)).toBeLessThanOrEqual(1);
    // Drawn again while the review was hidden, as when Claude edits files and you are in the chat.
    await page.locator(".kd-review-diffs").evaluate((pane) => {
      (pane as HTMLElement).style.display = "none";
    });
    await page.evaluate(() => {
      for (const wrap of document.querySelectorAll<HTMLElement>(".kd-review-file-head button")) {
        if (!wrap.textContent?.startsWith("Wrap")) continue;
        wrap.click();
        wrap.click();
      }
    });
    await frames();
    expect(await page.locator("[data-far]").count()).toBe(0);
    await page.locator(".kd-review-diffs").evaluate((pane) => {
      (pane as HTMLElement).style.display = "";
    });
    await frames();
    await frames();
    await expect.poll(kept, { timeout: 5000 }).toBeLessThan(1500);
    // To a line in the middle of a file that is left out.
    const line = page.locator('.kd-review-file[data-far] .kd-review-row[data-side="new"][data-at="100"]').first();
    const row = await line.elementHandle();
    await row?.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await frames();
    const at = await row?.evaluate((el) => {
      const [box, pane] = [el, el.closest(".kd-review-diffs")].map((e) => e?.getBoundingClientRect());
      return {
        off: (box?.top ?? 0) - (pane?.top ?? 0) - (pane?.height ?? 0) / 2,
        far: el.closest("[data-far]") !== null,
      };
    });
    expect(at?.far).toBe(false);
    expect(Math.abs(at?.off ?? 999)).toBeLessThan(40);
  });
});
