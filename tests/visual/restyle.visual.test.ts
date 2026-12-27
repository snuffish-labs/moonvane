import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { allocator } from "../../src/renderer/example/diff-data.js";
import { settings } from "../../src/renderer/example/settings-data.js";
import { builtPages } from "./diff-page.js";
import { pickMore } from "./more.js";

/**
 * How much of the window Chromium styles again when a review changes by one element. A `:has()` rule on the window can
 * make that all of it, from the first time Settings or the Tour was open: a second or more in a large review (#2121).
 */
const openWindow = builtPages(4207);

const lines = Array.from({ length: 900 }, (_, i) => ({
  kind: "add" as const,
  new: i + 1,
  text: `shelf[${i}] = crates;`,
}));
const long = ["a", "b", "c"].map((name) => ({
  path: `src/Orchard.Api/Storage/${name}.cs`,
  oldPath: `src/Orchard.Api/Storage/${name}.cs`,
  status: "added" as const,
  binary: false,
  added: lines.length,
  removed: 0,
  blob: `blob-${name}`,
  hunks: [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: lines.length, section: "", lines }],
}));

const data: BridgeData = {
  ...allocator,
  settings,
  sessions: [
    { id: "1", title: "Cool room registry", cwd: "/Users/me/work/orchard", state: "running", startedAt: Date.now() },
  ],
  diffs: long,
  pullDiffs: long,
};

/** The most elements one restyle takes after an element is added to the diffs. */
async function restyled(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  const counts: number[] = [];
  cdp.on("Tracing.dataCollected", ({ value }) => {
    for (const { name, args } of value as unknown as { name: string; args: { elementCount?: number } }[])
      if (name === "UpdateLayoutTree") counts.push(args.elementCount ?? 0);
  });
  const done = new Promise<unknown>((resolve) => cdp.once("Tracing.tracingComplete", resolve));
  await cdp.send("Tracing.start", { categories: "devtools.timeline" });
  await page.evaluate(() => {
    document.querySelector(".kd-review-diffs")?.append(document.createElement("div"));
    // Asking for a size has the styles worked out now.
    document.body.getBoundingClientRect();
  });
  await cdp.send("Tracing.end");
  await done;
  await cdp.detach();
  expect(counts).not.toEqual([]);
  return Math.max(...counts);
}

const REVIEWS = {
  "a pull request": async (page: Page) => {
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
  },
  "a session": (page: Page) =>
    page
      .getByRole("button", { name: /^Review/ })
      .first()
      .click(),
};

describe("A change in a review", () => {
  it.each(Object.entries(REVIEWS))(
    "restyles little of the window in %s, once Settings and the Tour were open",
    async (_, review) => {
      const page = await openWindow("mocha", "mac", data);
      const sidebar = page.getByRole("navigation", { name: "Sessions" });
      for (const cover of ["Settings", "Tour"] as const) {
        await pickMore(page, cover);
        const back = page.getByRole("button", { name: "Back to your sessions" });
        await back.waitFor();
        expect(await sidebar.isVisible()).toBe(false);
        await back.click();
        await sidebar.waitFor();
      }
      await review(page);
      await page.locator(".kd-review-diffs .kd-code").first().waitFor();
      expect(await page.evaluate(() => document.querySelectorAll(".kd-review-diffs *").length)).toBeGreaterThan(3000);
      expect(await restyled(page)).toBeLessThan(500);
    },
  );
});
